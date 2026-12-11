"use client"

import { useEffect, useRef, useState } from "react"
import axios from "axios"
import { detectPhotoCodes } from "../barcode/photo-codes"
import type { PantryPhotoKind } from "../constants"
import { useAddPantryPhoto, useOpenPantryDraft } from "./usePantry"

/** Foto na fila (ainda subindo ou esperando a vez). `itemNota`: foto do produto novo daquele item da nota (depara). */
export interface PendingUpload {
    localId: string
    tipo: PantryPhotoKind
    name: string
    previewUrl: string | null
    itemNota: string | null
}

/** O navegador mostra a miniatura (HEIC/HEIF não). */
export const browserShows = (mediaType: string) => !mediaType.includes("heic") && !mediaType.includes("heif")

/**
 * Fila de fotos do envio, uma por requisição (mantém a ordem e respeita o limite de corpo do servidor), presa a UM
 * rascunho: `envioId` é resolvido uma vez por lote (o rascunho mostrado ao enfileirar ou, sem ele, o que
 * `POST /despensa/envio` devolve ANTES do primeiro upload) e toda foto sai com ele. Se a abertura falha, o lote inteiro
 * é encerrado com aviso (nunca repete o POST, que poderia devolver outro rascunho). Se o rascunho preso é substituído por
 * outro (outra aba) ou o servidor responde 409, a `generation` sobe e o que ainda não subiu é abandonado, em vez de ir
 * para outro envio. Ponto único do envio da despensa e das fotos do produto novo no depara.
 *
 * Fotos de produto (`embalagem`) passam antes pelo leitor de código de barras do aparelho (`detectPhotoCodes`, até ~2 s
 * por foto, nunca bloqueia): os códigos achados vão junto do upload.
 */
export function usePhotoUploadQueue(currentId: string | null) {
    const [pending, setPending] = useState<PendingUpload[]>([])
    /** Fração enviada de cada foto na fila (`localId`). */
    const [progress, setProgress] = useState<Record<string, number>>({})
    const queue = useRef(Promise.resolve())
    const batch = useRef<{ generation: number; envioId: string | null }>({ generation: 0, envioId: currentId })
    /** Fotos ainda na fila (enviando ou esperando a vez). */
    const inFlight = useRef(0)
    const nextLocalId = useRef(0)
    const invalidateQueue = () => {
        batch.current = { generation: batch.current.generation + 1, envioId: null }
    }
    useEffect(() => {
        // Só outro rascunho invalida a fila. `null` na tela (descarte em outra aba ou leitura atrasada) não: se o rascunho
        // preso de fato sumiu, o próximo upload recebe 409 e a fila é invalidada ali.
        const bound = batch.current.envioId
        if (bound && currentId && bound !== currentId) invalidateQueue()
    }, [currentId])
    const addPhoto = useAddPantryPhoto()
    const openDraft = useOpenPantryDraft()

    const upload = (files: File[], tipo: PantryPhotoKind, itemNota: string | null = null) => {
        // Lote novo (fila vazia): prende ao envio mostrado AGORA, nunca a um rascunho de um lote anterior (que pode ter
        // sido descartado em outra aba). Com fotos ainda na fila, o lote continua preso ao rascunho dele.
        if (inFlight.current === 0) batch.current = { generation: batch.current.generation + 1, envioId: currentId }
        else if (!batch.current.envioId && currentId) batch.current = { ...batch.current, envioId: currentId }
        const startedIn = batch.current.generation
        if (!batch.current.envioId) {
            // Resolve o rascunho do lote uma única vez, antes das fotos.
            queue.current = queue.current.then(async () => {
                if (startedIn !== batch.current.generation || batch.current.envioId) return
                try {
                    const draft = await openDraft.mutateAsync()
                    if (startedIn === batch.current.generation && !batch.current.envioId) batch.current = { ...batch.current, envioId: draft.id }
                } catch {
                    // Sem id do rascunho (ex.: resposta perdida): o lote acaba aqui, com o aviso do hook.
                    if (startedIn === batch.current.generation) invalidateQueue()
                }
            })
        }
        for (const file of files) {
            const item: PendingUpload = { localId: `upload-${++nextLocalId.current}`, tipo, name: file.name, previewUrl: browserShows(file.type) ? URL.createObjectURL(file) : null, itemNota }
            setPending((current) => [...current, item])
            inFlight.current += 1
            queue.current = queue.current.then(async () => {
                try {
                    if (startedIn !== batch.current.generation || !batch.current.envioId) return
                    const codigos = tipo === "embalagem" ? await detectPhotoCodes(file) : []
                    if (startedIn !== batch.current.generation || !batch.current.envioId) return
                    await addPhoto.mutateAsync({ file, tipo, envioId: batch.current.envioId, codigos, itemNota, onProgress: (fraction) => setProgress((current) => ({ ...current, [item.localId]: fraction })) })
                } catch (error) {
                    // A mensagem já saiu no toast do hook. Só o 409 (rascunho descartado, substituído, fora de edição ou com
                    // fotos do outro tipo) invalida a fila; falha pontual (ex.: 503 do Storage) perde só esta foto.
                    if (startedIn === batch.current.generation && axios.isAxiosError(error) && error.response?.status === 409) invalidateQueue()
                } finally {
                    inFlight.current -= 1
                    setPending((current) => current.filter((row) => row.localId !== item.localId))
                    setProgress((current) => {
                        const rest = { ...current }
                        delete rest[item.localId]
                        return rest
                    })
                    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
                }
            })
        }
    }

    return { pending, progress, uploading: pending.length > 0, upload, invalidateQueue }
}
