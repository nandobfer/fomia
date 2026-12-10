"use client"

import { useEffect, useId, useRef, useState } from "react"
import axios from "axios"
import { AnimatePresence, motion } from "framer-motion"
import { Sparkles } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Collapse } from "@/components/motion/Collapse"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { DURATION } from "@/components/motion/presets"
import { Label } from "@/components/ui/label"
import { PhotoPicker, type PhotoPickerItem, type PhotoRejection } from "@/components/ui/photo-picker"
import { Textarea } from "@/components/ui/textarea"
import { withBasePath } from "@/lib/base-path"
import { PANTRY_MESSAGES, PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES, PANTRY_TEXT_MAX_LENGTH, type PantryPhotoKind } from "../constants"
import { useAddPantryPhoto, useCancelPantrySubmission, useOpenPantryDraft, useReadPantrySubmission, useRemovePantryPhoto } from "../hooks/usePantry"
import type { PantrySubmissionDto } from "../types"
import { ComposerCompact, draftSummary } from "./ComposerCompact"
import { ComposerNotice, ComposerReadError, ComposerReading } from "./ComposerStatus"

interface PendingUpload {
    localId: string
    tipo: PantryPhotoKind
    name: string
    previewUrl: string | null
}

const browserShows = (mediaType: string) => !mediaType.includes("heic") && !mediaType.includes("heif")
const rejectionMessage = (file: File, reason: PhotoRejection) => `${file.name}: ${reason === "size" ? PANTRY_MESSAGES.photoTooLarge : PANTRY_MESSAGES.photoInvalidType}`
const rejectPhoto = (file: File, reason: PhotoRejection) => toast.error(rejectionMessage(file, reason))
/** Botões do envio: 44 px e largura toda no celular. */
const ACTION_CLASS = "h-11 w-full sm:w-auto md:h-9"

/** O envio abre expandido quando o rascunho carregado já tem texto ou fotos. */
export const draftHasContent = (submission: PantrySubmissionDto | null) => Boolean(submission && (submission.texto.trim().length > 0 || submission.fotos.length > 0))

interface SubmissionComposerProps {
    submission: PantrySubmissionDto | null
    /** `null` enquanto a disponibilidade do agente carrega. */
    available: boolean | null
    /**
     * A última atualização do envio falhou: o que a tela mostra pode não ser mais o envio aberto. O formulário e o texto
     * ficam, mas a leitura não começa até a atualização voltar.
     */
    stale?: boolean
}

/**
 * Envio à IA: texto livre, fotos de nota fiscal e de embalagem (Galeria ou Câmera) e os estados da leitura. Compacto
 * (campo de uma linha e atalhos de foto) até a pessoa tocar no campo, digitar ou adicionar uma foto; recolher não
 * desmonta nada (texto, fila e uploads continuam).
 */
export function SubmissionComposer({ submission, available, stale = false }: SubmissionComposerProps) {
    const id = useId()
    const [texto, setTexto] = useState(submission?.texto ?? "")
    const [pending, setPending] = useState<PendingUpload[]>([])
    /** Fração enviada de cada foto na fila (`localId`). */
    const [progress, setProgress] = useState<Record<string, number>>({})
    const [expanded, setExpanded] = useState(() => draftHasContent(submission))
    const [confirmDiscard, setConfirmDiscard] = useState(false)
    const queue = useRef(Promise.resolve())
    /**
     * Fila de fotos presa a UM rascunho: `envioId` é resolvido uma vez por lote (o rascunho mostrado ao enfileirar ou,
     * sem ele, o que `POST /despensa/envio` devolve ANTES do primeiro upload) e toda foto sai com ele. Se a abertura falha,
     * o lote inteiro é encerrado com aviso (nunca repete o POST, que poderia devolver outro rascunho). Se o rascunho preso
     * é substituído por outro (outra aba) ou o servidor responde 409, a `generation` sobe e o que ainda não subiu é
     * abandonado, em vez de ir para outro envio.
     */
    const batch = useRef<{ generation: number; envioId: string | null }>({ generation: 0, envioId: submission?.id ?? null })
    /** Fotos ainda na fila (enviando ou esperando a vez). */
    const inFlight = useRef(0)
    const invalidateQueue = () => {
        batch.current = { generation: batch.current.generation + 1, envioId: null }
    }
    const currentId = submission?.id ?? null
    useEffect(() => {
        // Só outro rascunho invalida a fila. `null` na tela (descarte em outra aba ou leitura atrasada) não: se o rascunho
        // preso de fato sumiu, o próximo upload recebe 409 e a fila é invalidada ali.
        const bound = batch.current.envioId
        if (bound && currentId && bound !== currentId) invalidateQueue()
    }, [currentId])
    const addPhoto = useAddPantryPhoto()
    const openDraft = useOpenPantryDraft()
    const removePhoto = useRemovePantryPhoto()
    const read = useReadPantrySubmission()
    const cancel = useCancelPantrySubmission()

    const status = submission?.status ?? "rascunho"
    const processing = status === "processando" || read.isPending
    const unavailable = available === false
    const locked = processing || unavailable || cancel.isPending
    const uploading = pending.length > 0
    const photos = submission?.fotos ?? []
    const hasContent = texto.trim().length > 0 || photos.length > 0

    // Uma foto por requisição, em fila (mantém a ordem e respeita o limite de corpo do servidor).
    const upload = (files: File[], tipo: PantryPhotoKind) => {
        setExpanded(true)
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
            const item: PendingUpload = { localId: crypto.randomUUID(), tipo, name: file.name, previewUrl: browserShows(file.type) ? URL.createObjectURL(file) : null }
            setPending((current) => [...current, item])
            inFlight.current += 1
            queue.current = queue.current.then(async () => {
                try {
                    if (startedIn !== batch.current.generation || !batch.current.envioId) return
                    await addPhoto.mutateAsync({ file, tipo, envioId: batch.current.envioId, onProgress: (fraction) => setProgress((current) => ({ ...current, [item.localId]: fraction })) })
                } catch (error) {
                    // A mensagem já saiu no toast do hook. Só o 409 (rascunho descartado, substituído ou fora de edição)
                    // invalida a fila; falha pontual (ex.: 503 do Storage) perde só esta foto e as seguintes continuam.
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

    const pickerItems = (tipo: PantryPhotoKind): PhotoPickerItem[] => [
        ...photos.filter((photo) => photo.tipo === tipo).map((photo) => ({ id: photo.id, name: photo.nome || "Foto", previewUrl: browserShows(photo.mediaType) ? withBasePath(`/api/despensa/envio/fotos/${photo.id}`) : null })),
        ...pending.filter((item) => item.tipo === tipo).map((item) => ({ id: item.localId, name: item.name, previewUrl: item.previewUrl, uploading: true, progress: progress[item.localId] })),
    ]

    const submit = () => {
        if (!hasContent) {
            toast.error(PANTRY_MESSAGES.emptySubmission)
            return
        }
        if (stale) return
        read.mutate({ texto, id: submission?.id ?? null, revisao: submission?.revisao ?? null })
    }

    const summary = draftSummary({ photos: photos.length, hasText: texto.trim().length > 0, uploading: pending.length })
    const picker = (tipo: PantryPhotoKind, label: string, description: string) => (
        <PhotoPicker
            label={label}
            description={description}
            mimeTypes={PANTRY_PHOTO_MIME_TYPES}
            maxBytes={PANTRY_PHOTO_MAX_BYTES}
            photos={pickerItems(tipo)}
            disabled={locked}
            onAdd={(files) => upload(files, tipo)}
            onRemove={(photoId) => removePhoto.mutate(photoId)}
            onReject={rejectPhoto}
        />
    )

    return (
        <section aria-label="Adicionar à despensa" className="overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm">
            <PresenceSwap swapKey={processing ? "lendo" : "envio"}>
                {processing ? (
                    <ComposerReading />
                ) : (
                    <>
                        <Collapse show={status === "erro"}>
                            <ComposerReadError disabled={locked || stale} onRetry={submit} />
                        </Collapse>
                        <Collapse show={status === "rascunho" && Boolean(submission?.semItens)}>
                            <ComposerNotice>{PANTRY_MESSAGES.noItems}</ComposerNotice>
                        </Collapse>
                        <Collapse show={unavailable}>
                            <ComposerNotice>{PANTRY_MESSAGES.agentUnavailable}</ComposerNotice>
                        </Collapse>
                        <div className="flex flex-col gap-3 p-4">
                            <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`${id}-texto`} className="flex items-center gap-2 text-sm font-semibold">
                                    <Sparkles className="h-4 w-4 text-primary" aria-hidden />
                                    O que você comprou?
                                </Label>
                                <Textarea
                                    id={`${id}-texto`}
                                    rows={expanded ? 4 : 1}
                                    maxLength={PANTRY_TEXT_MAX_LENGTH}
                                    value={texto}
                                    disabled={locked}
                                    className={expanded ? undefined : "min-h-11 resize-none"}
                                    placeholder='Ex.: "comprei 2 kg de arroz e uma dúzia de ovos" ou "comprei 3 destes"'
                                    onFocus={() => setExpanded(true)}
                                    onChange={(event) => {
                                        setTexto(event.target.value)
                                        setExpanded(true)
                                    }}
                                />
                            </div>
                            <Collapse show={!expanded} className="-mt-3 pt-3">
                                <ComposerCompact summary={summary} disabled={locked} onAdd={upload} onReject={rejectPhoto} />
                            </Collapse>
                            <AnimatePresence initial={false}>
                                {expanded && (
                                    <motion.div
                                        key="expandido"
                                        className="flex flex-col gap-5 overflow-hidden"
                                        initial={{ height: 0, opacity: 0 }}
                                        animate={{ height: "auto", opacity: 1 }}
                                        exit={{ height: 0, opacity: 0 }}
                                        transition={{ duration: DURATION.base, ease: "easeOut" }}
                                    >
                                        {picker("nota", "Nota fiscal", "Fonte de verdade para o nome e a quantidade de cada item.")}
                                        {picker("embalagem", "Embalagens", "Frente, verso ou os dois. Completam marca, categorias, código de barras e informações nutricionais.")}
                                        <Collapse show={uploading} className="-mt-5 pt-5">
                                            <p className="text-xs text-muted-foreground">Aguarde as fotos terminarem de subir para ler ou descartar o envio.</p>
                                        </Collapse>
                                        <Collapse show={stale} className="-mt-5 pt-5">
                                            <p className="text-xs text-muted-foreground">Atualize o envio para ler com IA.</p>
                                        </Collapse>
                                        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                                            <Button type="button" variant="ghost" className={ACTION_CLASS} onClick={() => setExpanded(false)}>
                                                Fechar
                                            </Button>
                                            {submission && (
                                                <Button type="button" variant="outline" className={ACTION_CLASS} disabled={locked || uploading} onClick={() => setConfirmDiscard(true)}>
                                                    Descartar envio
                                                </Button>
                                            )}
                                            <Button type="button" className={ACTION_CLASS} disabled={locked || uploading || stale || !hasContent} onClick={submit}>
                                                <Sparkles className="mr-2 h-4 w-4" aria-hidden />
                                                Ler com IA
                                            </Button>
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </>
                )}
            </PresenceSwap>
            <ConfirmDialog
                open={confirmDiscard}
                onOpenChange={setConfirmDiscard}
                title="Descartar o envio?"
                description="O texto e as fotos deste envio serão apagados."
                confirmLabel="Descartar"
                cancelLabel="Voltar"
                variant="destructive"
                touch
                pending={cancel.isPending}
                onConfirm={() => {
                    if (!submission || uploading) return
                    invalidateQueue()
                    cancel.mutate(
                        { id: submission.id, revisao: submission.revisao },
                        {
                            onSuccess: () => {
                                setTexto("")
                                setExpanded(false)
                            },
                            onSettled: () => setConfirmDiscard(false),
                        },
                    )
                }}
            />
        </section>
    )
}
