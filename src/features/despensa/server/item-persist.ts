import { Types } from "mongoose"
import { copyFile } from "@nandobfer/integracoes/storage-s3/server"
import { DomainError } from "@/lib/api/route"
import type { IPantryItem, IPantryPhoto } from "@/lib/db/models/PantryItem"
import type { IPantrySubmissionPhoto } from "@/lib/db/models/PantrySubmission"
import { PANTRY_ITEM_PHOTOS_MAX } from "../constants"
import type { MergeableItem } from "../merge"
import { normalizeBarcode, normalizeName, uniqueCategories } from "../normalize"
import { withCover } from "../photos"
import { EMPTY_NUTRITION, type ReviewItem } from "../schemas"
import { isStorableQuantity } from "../units"
import { itemPhotoKey } from "./photo-keys"
import { flushPhotoDeletionQuietly, queuePhotoDeletion } from "./storage-trash"

/**
 * Gravação de itens a partir de um envio (SOMENTE servidor), comum à conferência, ao "Adicionar produto" gravado direto
 * e ao depara da nota: a conversão para o formato da soma, a cópia das fotos do envio para a pasta do item (chave
 * exclusiva por tentativa) e o documento persistido (com a capa e os nomes da nota normalizados).
 */

/** Foto no meio da soma: do item (já na pasta dele) ou do envio (copiada ao gravar). */
export type MergePhoto = IPantryPhoto & { origem: "item" | "envio" }

export type ExistingMergeable = MergeableItem<MergePhoto> & { id: string; versao: number }

export const oid = (id: string) => new Types.ObjectId(id)
export const isDuplicateKey = (error: unknown) => typeof error === "object" && error !== null && (error as { code?: unknown }).code === 11000

/** Um item somado mudou entre a leitura e a gravação (ex.: ajuste de quantidade): o plano é refeito. */
export class PantryChangedError extends Error {}

/** Tentativas de refazer o plano quando a despensa muda no meio (versão ou E11000). */
export const SAVE_ATTEMPTS = 3

export const pantryChanged = () => new DomainError(409, "A despensa mudou enquanto salvava. Tente de novo.", "PANTRY_CHANGED")
export const quantityOverflow = () => new DomainError(400, "A soma passa do maior valor aceito para a quantidade.", "QUANTITY_OVERFLOW")

export function existingToMergeable(item: IPantryItem): ExistingMergeable {
    return {
        id: String(item._id),
        versao: item.versao ?? 0,
        nome: item.nome,
        quantidade: item.quantidade,
        embalagem: item.embalagem,
        conteudoValor: item.conteudoValor ?? null,
        conteudoUnidade: item.conteudoUnidade ?? null,
        categorias: item.categorias ?? [],
        marca: item.marca ?? null,
        codigoBarras: item.codigoBarras ?? null,
        nutricional: { ...EMPTY_NUTRITION, ...(item.nutricional ?? {}) },
        nutricionalExtra: (item.nutricionalExtra ?? []).map(({ nome, valor, unidade }) => ({ nome, valor, unidade })),
        validade: item.validade ?? null,
        nomesNota: item.nomesNota ?? [],
        fotos: withCover((item.fotos ?? []).map((foto) => ({ id: foto.id, key: foto.key, mediaType: foto.mediaType, capa: Boolean(foto.capa), origem: "item" as const }))),
    }
}

/** Fotos do envio pelos ids, na ordem pedida e sem repetir (ids que não são do envio ficam de fora). */
export function submissionPhotosOf(ids: readonly string[], photos: ReadonlyMap<string, IPantrySubmissionPhoto>): MergePhoto[] {
    return [...new Set(ids)].flatMap((id) => {
        const photo = photos.get(id)
        return photo ? [{ id: photo.id, key: photo.key, mediaType: photo.mediaType, capa: false, origem: "envio" as const }] : []
    })
}

export function reviewToMergeable(item: ReviewItem, photos: ReadonlyMap<string, IPantrySubmissionPhoto>): MergeableItem<MergePhoto> {
    return {
        nome: item.nome.trim(),
        quantidade: item.quantidade,
        embalagem: item.embalagem,
        conteudoValor: item.conteudoValor,
        conteudoUnidade: item.conteudoUnidade,
        categorias: item.categorias,
        marca: item.marca,
        codigoBarras: normalizeBarcode(item.codigoBarras),
        nutricional: item.nutricional,
        nutricionalExtra: item.nutricionalExtra,
        validade: item.validade ?? null,
        nomesNota: [],
        fotos: submissionPhotosOf(item.fotos, photos),
    }
}

/**
 * Só a quantidade (e a embalagem, para o granel somar o conteúdo) de um item lido: o vínculo do depara soma no produto
 * escolhido sem trazer código, marca, categorias nem nutrição da linha da nota para o cadastro.
 */
export function quantityOnly(item: ReviewItem, quantidade: number): MergeableItem<MergePhoto> {
    return { nome: item.nome.trim(), quantidade, embalagem: item.embalagem, conteudoValor: item.conteudoValor, conteudoUnidade: item.conteudoUnidade, categorias: [], marca: null, codigoBarras: null, nutricional: { ...EMPTY_NUTRITION }, nutricionalExtra: [], validade: null, nomesNota: [], fotos: [] }
}

/**
 * Teto aplicado só às fotos NOVAS (as do envio): as que o item já tem ficam todas — inclusive num item antigo com mais
 * de 12 — e a capa escolhida continua. As novas entram só até completar o teto; as que passam são contadas.
 */
export function capPhotos(fotos: readonly MergePhoto[], max = PANTRY_ITEM_PHOTOS_MAX): { fotos: MergePhoto[]; descartadas: number } {
    let room = Math.max(0, max - fotos.filter((foto) => foto.origem === "item").length)
    let descartadas = 0
    const kept = fotos.filter((foto) => {
        if (foto.origem === "item") return true
        if (room > 0) {
            room -= 1
            return true
        }
        descartadas += 1
        return false
    })
    return { fotos: withCover(kept), descartadas }
}

/**
 * Lista final de fotos do item: as do envio são copiadas para a pasta do item com chaves exclusivas desta tentativa
 * (anotadas em `copied`); só a tentativa confirmada grava as dela no item, e a limpeza de uma tentativa perdida nunca
 * alcança a foto já gravada por outra. A capa é mantida.
 */
export async function settlePhotos(userId: string, itemId: string, fotos: readonly MergePhoto[], copied: string[], token: string): Promise<IPantryPhoto[]> {
    const out: IPantryPhoto[] = []
    for (const foto of withCover(fotos)) {
        if (foto.origem === "item") {
            out.push({ id: foto.id, key: foto.key, mediaType: foto.mediaType, capa: Boolean(foto.capa) })
            continue
        }
        const key = itemPhotoKey(userId, itemId, foto.id, foto.mediaType, token)
        await copyFile(foto.key, key)
        copied.push(key)
        out.push({ id: foto.id, key, mediaType: foto.mediaType, capa: Boolean(foto.capa) })
    }
    return out
}

/** Cópias de uma tentativa que não foi gravada: sem referência, vão para a exclusão. */
export async function discardCopies(userId: string, copied: readonly string[]): Promise<void> {
    if (!copied.length) return
    await queuePhotoDeletion(userId, copied).catch(() => undefined)
    await flushPhotoDeletionQuietly(copied)
}

export function persistable(dados: MergeableItem<MergePhoto>, fotos: IPantryPhoto[]) {
    const categorias = uniqueCategories(dados.categorias)
    const nomesNota = dados.nomesNota ?? []
    return {
        nome: dados.nome,
        nomeNormalizado: normalizeName(dados.nome),
        quantidade: dados.quantidade,
        embalagem: dados.embalagem,
        conteudoValor: dados.conteudoValor,
        conteudoUnidade: dados.conteudoUnidade,
        categorias,
        categoriasNormalizadas: categorias.map(normalizeName),
        marca: dados.marca,
        codigoBarras: normalizeBarcode(dados.codigoBarras),
        nutricional: dados.nutricional,
        nutricionalExtra: dados.nutricionalExtra,
        validade: dados.validade ?? null,
        nomesNota,
        nomesNotaNormalizados: nomesNota.map(normalizeName),
        fotos,
    }
}

/** Soma que passa do maior número finito (embalagens ou conteúdo a granel) não é gravada. */
export function assertStorable(rows: readonly MergeableItem<unknown>[]): void {
    if (rows.some((row) => !isStorableQuantity(row.quantidade) || (row.conteudoValor !== null && !isStorableQuantity(row.conteudoValor)))) throw quantityOverflow()
}

/** Filtro de versão: item antigo sem `versao` conta como 0. */
export const versionFilter = (versao: number) => (versao === 0 ? { $in: [0, null] } : versao)
