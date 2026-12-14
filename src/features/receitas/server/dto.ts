import { Types } from "mongoose"
import { DomainError } from "@/lib/api/route"
import type { IRecipe, IRecipeVersion } from "@/lib/db/models/Recipe"
import type { IRecipeGeneration } from "@/lib/db/models/RecipeGeneration"
import type { PantryUsageLevel } from "../constants"
import type { RecipeCardDto, RecipeContent, RecipeDetailDto, RecipeGenerationDto, RecipeRequest, RecipeVersionDto, RecipeVersionSummaryDto } from "../types"

/** Conversões e erros comuns das Receitas (SOMENTE servidor). */

export const RECIPE_AUDIT_ENTITY = "Receita"

export const recipeNotFound = () => new DomainError(404, "Receita não encontrada", "NOT_FOUND")
export const generationNotFound = () => new DomainError(404, "Pedido não encontrado", "NOT_FOUND")

/** Id válido em ObjectId, ou `null` (id inválido responde 404 como o de outra pessoa). */
export const toObjectId = (id: string | null | undefined) => (id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null)
export const oid = (id: string) => new Types.ObjectId(id)

/** Número da versão na rota (inteiro positivo); outro valor responde 404. */
export function versionNumber(raw: string): number {
    const value = Number(raw)
    if (!Number.isInteger(value) || value < 1) throw new DomainError(404, "Versão não encontrada", "NOT_FOUND")
    return value
}

const iso = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString() : null)

export function toRequest(raw: IRecipe["pedido"] | null | undefined): RecipeRequest {
    return {
        texto: raw?.texto ?? "",
        restricoes: (raw?.restricoes ?? []).map(({ chave, rotulo }) => ({ chave, rotulo })),
        porcoes: raw?.porcoes ?? 2,
        slider: (raw?.slider ?? 1) as PantryUsageLevel,
        priorizarVencimento: Boolean(raw?.priorizarVencimento),
    }
}

export function toCardDto(recipe: Pick<IRecipe, "_id" | "titulo" | "atual" | "nota" | "cozinhadaVezes" | "ultimaVezCozinhada" | "restricoes" | "createdAt">): RecipeCardDto {
    return {
        id: String(recipe._id),
        titulo: recipe.titulo,
        descricao: recipe.atual?.descricao ?? "",
        porcoes: recipe.atual?.porcoes ?? 0,
        tempoPreparoMin: recipe.atual?.tempoPreparoMin ?? 0,
        nota: recipe.nota ?? null,
        cozinhadaVezes: recipe.cozinhadaVezes ?? 0,
        ultimaVezCozinhada: iso(recipe.ultimaVezCozinhada),
        restricoes: (recipe.restricoes ?? []).map(({ chave, rotulo }) => ({ chave, rotulo })),
        createdAt: iso(recipe.createdAt) ?? new Date().toISOString(),
    }
}

export function toVersionSummary(version: IRecipeVersion): RecipeVersionSummaryDto {
    return {
        numero: version.numero,
        criadaEm: iso(version.criadaEm) ?? new Date().toISOString(),
        origem: version.origem,
        pedidoAjuste: version.pedidoAjuste ?? null,
        restauradaDe: version.restauradaDe ?? null,
        oQueMudou: version.oQueMudou ?? null,
        titulo: version.conteudo?.titulo ?? "",
    }
}

export const toVersionDto = (version: IRecipeVersion): RecipeVersionDto => ({ ...toVersionSummary(version), conteudo: version.conteudo as RecipeContent })

export function toGenerationDto(generation: IRecipeGeneration): RecipeGenerationDto {
    return {
        id: String(generation._id),
        tipo: generation.tipo,
        status: generation.status,
        receitaId: generation.receitaId ? String(generation.receitaId) : null,
        erro: generation.erro ?? null,
        pedido: toRequest(generation.pedido),
        ajuste: generation.ajuste ?? null,
        createdAt: iso(generation.createdAt) ?? new Date().toISOString(),
        atualizadoEm: iso(generation.updatedAt) ?? iso(generation.createdAt) ?? new Date().toISOString(),
    }
}

export function toDetailDto(recipe: IRecipe, ajuste: IRecipeGeneration | null, lidoEm: Date = new Date()): RecipeDetailDto {
    const versions = [...(recipe.versoes ?? [])].sort((a, b) => b.numero - a.numero)
    const current = versions.find((version) => version.numero === recipe.versaoAtual) ?? versions[0]!
    return {
        ...toCardDto(recipe),
        pedido: toRequest(recipe.pedido),
        versaoAtual: recipe.versaoAtual,
        atual: recipe.atual as RecipeContent,
        versao: toVersionSummary(current),
        versoes: versions.map(toVersionSummary),
        ajuste: ajuste ? toGenerationDto(ajuste) : null,
        lidoEm: lidoEm.toISOString(),
    }
}
