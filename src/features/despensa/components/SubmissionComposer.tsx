"use client"

import { useId, useState } from "react"
import { Sparkles } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Collapse } from "@/components/motion/Collapse"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { Label } from "@/components/ui/label"
import { PhotoPicker, type PhotoPickerItem, type PhotoRejection } from "@/components/ui/photo-picker"
import { Textarea } from "@/components/ui/textarea"
import { withBasePath } from "@/lib/base-path"
import { PANTRY_MESSAGES, PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES, PANTRY_PRODUCT_PHOTOS_MAX, PANTRY_TEXT_MAX_LENGTH, photoRejectionMessage, photosOverLimitMessage, type PantryPhotoKind } from "../constants"
import { useCancelPantrySubmission, useReadPantrySubmission, useRemovePantryPhoto } from "../hooks/usePantry"
import { browserShows, usePhotoUploadQueue } from "../hooks/usePhotoUploadQueue"
import type { PantrySubmissionDto } from "../types"
import { ComposerCompact, PHOTO_ACTIONS, draftSummary } from "./ComposerCompact"
import { ComposerNotice, ComposerReadError, ComposerReading } from "./ComposerStatus"

const rejectPhoto = (file: File, reason: PhotoRejection) => toast.error(photoRejectionMessage(file, reason))
/** Botões do envio: 44 px e largura toda no celular. */
const ACTION_CLASS = "h-11 w-full sm:w-auto md:h-9"

/** O envio abre expandido quando o rascunho carregado já tem texto ou fotos. */
export const draftHasContent = (submission: PantrySubmissionDto | null) => Boolean(submission && (submission.texto.trim().length > 0 || submission.fotos.length > 0))

/** Tipo de foto que o envio já tem (as que sobem também contam): um envio é de um produto ou de uma nota. */
export const submissionPhotoKind = (kinds: readonly PantryPhotoKind[]): PantryPhotoKind | null => kinds[0] ?? null

const SECTION_DESCRIPTIONS: Record<PantryPhotoKind, string> = {
    embalagem: `Frente, verso, rótulo ou o código de barras de UM produto (até ${PANTRY_PRODUCT_PHOTOS_MAX} fotos). Já cadastrado pelo código, soma 1 na despensa.`,
    nota: "Fonte de verdade para o nome e a quantidade de cada item; depois você escolhe o produto de cada um.",
}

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
 * Envio à IA: texto livre, "Adicionar produto" (fotos de UM produto) ou "Enviar nota" (fotos da nota fiscal), pela
 * Galeria ou pela Câmera do aparelho, e os estados da leitura. Compacto (campo de uma linha e os dois botões) até a
 * pessoa tocar no campo, digitar ou adicionar uma foto; recolher não desmonta nada (texto, fila e uploads continuam).
 */
export function SubmissionComposer({ submission, available, stale = false }: SubmissionComposerProps) {
    const id = useId()
    const [texto, setTexto] = useState(submission?.texto ?? "")
    const [expanded, setExpanded] = useState(() => draftHasContent(submission))
    const [confirmDiscard, setConfirmDiscard] = useState(false)
    const currentId = submission?.id ?? null
    /** Fila de fotos presa a UM rascunho (ver `usePhotoUploadQueue`). */
    const { pending, progress, uploading, upload: enqueue, invalidateQueue } = usePhotoUploadQueue(currentId)
    const removePhoto = useRemovePantryPhoto()
    const read = useReadPantrySubmission()
    const cancel = useCancelPantrySubmission()

    const status = submission?.status ?? "rascunho"
    const processing = status === "processando" || read.isPending
    const unavailable = available === false
    const locked = processing || unavailable || cancel.isPending
    const photos = (submission?.fotos ?? []).filter((photo) => !photo.itemNota)
    const queued = pending.filter((item) => !item.itemNota)
    const kind = submissionPhotoKind([...photos.map((photo) => photo.tipo), ...queued.map((item) => item.tipo)])
    const hasContent = texto.trim().length > 0 || photos.length > 0

    const upload = (files: File[], tipo: PantryPhotoKind) => {
        setExpanded(true)
        enqueue(files, tipo)
    }

    /** Fotos de produto até o teto do envio; as que passam não sobem e o aviso diz quantas. A nota não tem teto. */
    const addWithinLimit = (files: File[], tipo: PantryPhotoKind) => {
        if (tipo !== "embalagem") return upload(files, tipo)
        const room = Math.max(0, PANTRY_PRODUCT_PHOTOS_MAX - photos.length - queued.length)
        if (files.length > room) toast.warning(photosOverLimitMessage(files.length - room, PANTRY_PRODUCT_PHOTOS_MAX))
        if (room > 0) upload(files.slice(0, room), tipo)
    }

    const pickerItems = (tipo: PantryPhotoKind): PhotoPickerItem[] => [
        ...photos.filter((photo) => photo.tipo === tipo).map((photo) => ({ id: photo.id, name: photo.nome || "Foto", previewUrl: browserShows(photo.mediaType) ? withBasePath(`/api/despensa/envio/fotos/${photo.id}`) : null })),
        ...queued.filter((item) => item.tipo === tipo).map((item) => ({ id: item.localId, name: item.name, previewUrl: item.previewUrl, uploading: true, progress: progress[item.localId] })),
    ]

    const submit = () => {
        if (!hasContent) {
            toast.error(PANTRY_MESSAGES.emptySubmission)
            return
        }
        if (stale) return
        read.mutate({ texto, id: submission?.id ?? null, revisao: submission?.revisao ?? null })
    }

    const summary = draftSummary({ photos: photos.length, hasText: texto.trim().length > 0, uploading: queued.length })
    const productFull = kind === "embalagem" && photos.length + queued.length >= PANTRY_PRODUCT_PHOTOS_MAX
    const picker = (tipo: PantryPhotoKind, label: string) => (
        <PhotoPicker
            key={tipo}
            label={label}
            description={SECTION_DESCRIPTIONS[tipo]}
            mimeTypes={PANTRY_PHOTO_MIME_TYPES}
            maxBytes={PANTRY_PHOTO_MAX_BYTES}
            photos={pickerItems(tipo)}
            disabled={locked}
            addDisabled={tipo === "embalagem" && productFull}
            onAdd={(files) => addWithinLimit(files, tipo)}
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
                                <ComposerCompact summary={summary} disabled={locked} kind={kind} onAdd={addWithinLimit} onReject={rejectPhoto} />
                            </Collapse>
                            {/* Expandir/recolher abre e fecha a altura; com movimento reduzido, troca na hora (`Collapse`). */}
                            <Collapse show={expanded} className="flex flex-col gap-5" testId="composer-expanded">
                                {/* Só a seção do tipo do envio; sem fotos, as duas. */}
                                {PHOTO_ACTIONS.filter((action) => kind === null || kind === action.tipo).map((action) => picker(action.tipo, action.section))}
                                <Collapse show={kind !== null} className="-mt-5 pt-5">
                                    <p className="text-xs text-muted-foreground">{PANTRY_MESSAGES.kindMismatch}</p>
                                </Collapse>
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
                            </Collapse>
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
