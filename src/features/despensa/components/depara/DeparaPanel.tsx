"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { toast } from "sonner"
import { fadeUp, listItem } from "@/components/motion/presets"
import { useShake } from "@/components/motion/useShake"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { apiErrorMessage } from "@/lib/api"
import { PANTRY_MESSAGES } from "../../constants"
import { deparaPayload, deparaStorageKey, deparaSummary, initialDeparaChoices, isDecided, mergeStoredChoices, pendingCount, resolveDeparaReadings, type DeparaChoice, type DeparaChoices } from "../../depara-choices"
import { useCancelPantrySubmission, useConcludeDepara, useReadDeparaProduct, useRemovePantryPhoto } from "../../hooks/usePantry"
import { usePhotoUploadQueue } from "../../hooks/usePhotoUploadQueue"
import type { PantryItemDto, PantrySubmissionDto } from "../../types"
import { ReviewActionBar } from "../ReviewActionBar"
import { ReviewHeader } from "../ReviewHeader"
import { ReviewItemSheet } from "../ReviewItemSheet"
import { DeparaLineCard } from "./DeparaLineCard"
import { DeparaNewProduct } from "./DeparaNewProduct"

function readStored(envioId: string): unknown {
    try {
        const raw = typeof window === "undefined" ? null : window.localStorage.getItem(deparaStorageKey(envioId))
        return raw ? JSON.parse(raw) : null
    } catch {
        return null
    }
}

interface DeparaPanelProps {
    submission: PantrySubmissionDto
    existing: readonly PantryItemDto[]
    categories: readonly string[]
}

/**
 * Depara da nota (ocupa a tela, como a conferência): cada item da nota já vem com o produto mais parecido da despensa
 * (ou vazio); a pessoa troca pelo seletor, cria um produto novo (foto obrigatória, lida com IA) ou ignora. "Concluir"
 * só libera com todos os itens decididos. As escolhas ficam no `localStorage` (pelo id do envio) e sobrevivem a recarregar.
 */
export function DeparaPanel({ submission, existing, categories }: DeparaPanelProps) {
    const linhas = submission.linhasNota
    const [choices, setChoices] = useState<DeparaChoices>(() => mergeStoredChoices(initialDeparaChoices(linhas, existing), readStored(submission.id)))
    const [notices, setNotices] = useState<Record<string, string>>({})
    const [editing, setEditing] = useState<string | null>(null)
    const [confirmCancel, setConfirmCancel] = useState(false)
    const editOpener = useRef<HTMLElement | null>(null)
    const panelRef = useRef<HTMLDivElement>(null)
    const { pending, progress, upload } = usePhotoUploadQueue(submission.id)
    const removePhoto = useRemovePantryPhoto()
    const read = useReadDeparaProduct()
    const conclude = useConcludeDepara()
    const cancel = useCancelPantrySubmission()
    const [actionsRef, shakeActions] = useShake()
    const busy = conclude.isPending || cancel.isPending
    const existentes = useMemo(() => new Set(existing.map((item) => item.id)), [existing])
    const fotoIdsPorItem = useMemo(() => {
        const ids = new Map<string, string[]>()
        for (const foto of submission.fotos) if (foto.itemNota) ids.set(foto.itemNota, [...(ids.get(foto.itemNota) ?? []), foto.id])
        return ids
    }, [submission.fotos])
    const fotosPorItem = useMemo(() => new Map([...fotoIdsPorItem].map(([chave, ids]) => [chave, ids.length])), [fotoIdsPorItem])
    const pendentes = pendingCount(linhas, choices, existentes, fotosPorItem)
    const payload = deparaPayload(linhas, choices, existentes, fotosPorItem)

    useEffect(() => {
        try {
            window.localStorage.setItem(deparaStorageKey(submission.id), JSON.stringify(choices))
        } catch {
            // Sem armazenamento (modo privado cheio): as escolhas valem só nesta tela.
        }
    }, [choices, submission.id])

    // Leitura pedida que terminou (ou que deixou de valer porque as fotos mudaram): aplicada no próprio render (o React
    // refaz o render na hora, sem efeito em cascata).
    const resolved = resolveDeparaReadings(linhas, choices, submission.deparaLeituras, existing, fotoIdsPorItem)
    if (resolved) {
        setChoices(resolved.choices)
        setNotices((current) => ({ ...current, ...resolved.notices, ...Object.fromEntries(resolved.cleared.map((chave) => [chave, PANTRY_MESSAGES.deparaReadingStale])) }))
    }

    const change = (chave: string, choice: DeparaChoice) => {
        setChoices((current) => ({ ...current, [chave]: choice }))
        setNotices((current) => {
            const rest = { ...current }
            delete rest[chave]
            return rest
        })
    }

    const editingChoice = editing ? choices[editing] : undefined
    const editingDraft = editingChoice?.tipo === "novo" ? editingChoice.draft : null
    const editingLine = linhas.find((linha) => linha.chave === editing)

    const submit = () => {
        if (!payload) return
        conclude.mutate(
            { id: submission.id, revisao: submission.revisao, linhas: payload },
            {
                onSuccess: () => window.localStorage.removeItem(deparaStorageKey(submission.id)),
                onError: (error) => {
                    toast.error(apiErrorMessage(error, "Não foi possível concluir a nota."))
                    shakeActions()
                },
            },
        )
    }

    return (
        <div ref={panelRef} tabIndex={-1} className="flex flex-1 flex-col gap-4 outline-none" data-testid="depara-panel">
            <ReviewHeader title="Itens da nota" description="Escolha o produto da despensa de cada item, crie um produto novo ou ignore o que não for guardar." summary={deparaSummary(linhas.length, pendentes)} hasIssues={pendentes > 0} />
            {linhas.length === 0 ? (
                <motion.p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground" variants={fadeUp} initial="hidden" animate="visible">
                    Nenhum item na nota. Cancele para fazer um novo envio.
                </motion.p>
            ) : (
                <ul className="grid grid-cols-1 gap-2 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
                    <AnimatePresence initial={false}>
                        {linhas.map((linha) => {
                            const choice = choices[linha.chave] ?? { tipo: "vazio" }
                            const fotos = submission.fotos.filter((foto) => foto.itemNota === linha.chave)
                            const queued = pending.filter((item) => item.itemNota === linha.chave)
                            const reading = submission.deparaLeituras.find((row) => row.chave === linha.chave) ?? null
                            return (
                                <motion.li key={linha.chave} className="min-w-0" variants={listItem} initial="hidden" animate="visible" exit="exit">
                                    <DeparaLineCard
                                        linha={linha}
                                        choice={choice}
                                        products={existing}
                                        decided={isDecided(choice, existentes, fotos.length > 0)}
                                        disabled={busy}
                                        notice={notices[linha.chave] ?? null}
                                        onChange={(next) => change(linha.chave, next)}
                                        newProduct={
                                            choice.tipo === "novo" ? (
                                                <DeparaNewProduct
                                                    descricao={linha.descricao}
                                                    photos={fotos}
                                                    pending={queued}
                                                    progress={progress}
                                                    reading={reading}
                                                    aguardando={choice.aguardando || (read.isPending && read.variables?.chave === linha.chave)}
                                                    draft={choice.draft}
                                                    disabled={busy}
                                                    onAddPhotos={(files) => upload(files, "embalagem", linha.chave)}
                                                    onRemovePhoto={(photoId) => removePhoto.mutate(photoId)}
                                                    onRead={() => read.mutate({ id: submission.id, revisao: submission.revisao, chave: linha.chave }, { onSuccess: () => change(linha.chave, { tipo: "novo", aguardando: true, draft: null }) })}
                                                    onEdit={(trigger) => {
                                                        editOpener.current = trigger
                                                        setEditing(linha.chave)
                                                    }}
                                                />
                                            ) : null
                                        }
                                    />
                                </motion.li>
                            )
                        })}
                    </AnimatePresence>
                </ul>
            )}
            <ReviewActionBar ready={payload !== null && linhas.length > 0} busy={busy} saving={conclude.isPending} pendingIssues={false} pendingMessage={pendentes > 0 ? PANTRY_MESSAGES.deparaIncomplete : undefined} saveLabel="Concluir" onCancel={() => setConfirmCancel(true)} onSave={submit} shakeRef={actionsRef} />
            <ReviewItemSheet
                item={editingDraft}
                photos={editing ? submission.fotos.filter((foto) => foto.itemNota === editing) : []}
                mergeTarget={null}
                categorySuggestions={categories}
                nomeNota={editingLine?.descricao ?? null}
                removeLabel="Desfazer produto novo"
                disabled={busy}
                onChange={(next) => editing && change(editing, { tipo: "novo", aguardando: false, draft: next, leituraId: editingChoice?.tipo === "novo" ? (editingChoice.leituraId ?? null) : null })}
                onRemove={() => {
                    if (editing) change(editing, { tipo: "vazio" })
                    setEditing(null)
                }}
                onClose={() => setEditing(null)}
                returnFocus={() => (editOpener.current?.isConnected ? editOpener.current : panelRef.current)}
            />
            <ConfirmDialog
                open={confirmCancel}
                onOpenChange={setConfirmCancel}
                title="Descartar a nota?"
                description="Nada será gravado e as fotos do envio serão apagadas."
                confirmLabel="Descartar"
                cancelLabel="Voltar"
                variant="destructive"
                touch
                pending={cancel.isPending}
                onConfirm={() =>
                    cancel.mutate(
                        { id: submission.id, revisao: submission.revisao },
                        {
                            onSuccess: () => window.localStorage.removeItem(deparaStorageKey(submission.id)),
                            onSettled: () => setConfirmCancel(false),
                        },
                    )
                }
            />
        </div>
    )
}
