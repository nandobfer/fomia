"use client"

import { useEffect, useRef, useState, type RefObject } from "react"
import { Sparkles } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { PhotoPicker, type PhotoPickerItem, type PhotoRejection } from "@/components/ui/photo-picker"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import { withBasePath } from "@/lib/base-path"
import { PANTRY_MESSAGES, PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES, PANTRY_PRODUCT_PHOTOS_MAX, photoRejectionMessage, photosOverLimitMessage, type PantryPhotoKind } from "../constants"
import { useCancelPantrySubmission, useReadPantrySubmission, useRemovePantryPhoto } from "../hooks/usePantry"
import { browserShows, usePhotoUploadQueue } from "../hooks/usePhotoUploadQueue"
import type { PantrySubmissionDto } from "../types"
import { draftSummary } from "./ComposerCompact"
import { SubmissionFab, submissionFabState } from "./SubmissionFab"
import { SubmissionForm } from "./SubmissionForm"

const rejectPhoto = (file: File, reason: PhotoRejection) => toast.error(photoRejectionMessage(file, reason))
/** Botões do rodapé do modal: 44 px e largura toda no celular. */
const ACTION_CLASS = "h-11 w-full sm:w-auto md:h-9"

/** O envio abre expandido quando o rascunho carregado já tem texto ou fotos. */
export const draftHasContent = (submission: PantrySubmissionDto | null) => Boolean(submission && (submission.texto.trim().length > 0 || submission.fotos.length > 0))

/** Tipo de foto que o envio já tem (as que sobem também contam): um envio é de um produto ou de uma nota. */
export const submissionPhotoKind = (kinds: readonly PantryPhotoKind[]): PantryPhotoKind | null => kinds[0] ?? null

/**
 * O modal fecha sozinho quando a leitura termina gravando direto: o envio some (o aviso "<nome>: +1 …" já sai). Erro
 * e "nenhum item" mantêm o envio aberto (o modal fica, com o aviso); a conferência troca a etapa da tela. `processing`
 * é a leitura ACEITA pelo servidor (o envio em `processando`), nunca o pedido saindo: um POST que falha (sem rede) deixa
 * o envio nulo e não pode passar por gravação.
 */
export const closeAfterRead = (before: { processing: boolean }, after: { processing: boolean; submission: PantrySubmissionDto | null }) => before.processing && !after.processing && after.submission === null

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
    /** Tentar a atualização do envio de novo (aviso de `stale`). */
    onRefresh?: () => void
    /** Modal aberto (estado do `SubmissionDock`, que também fecha pelo voltar). */
    open: boolean
    onOpenChange: (open: boolean) => void
    fabRef?: RefObject<HTMLButtonElement | null>
    /** O voltar do aparelho pergunta antes aqui: `true` = uma camada interna tratou o voltar e o modal fica. */
    backInterceptRef?: RefObject<(() => boolean) | null>
}

/**
 * Envio à IA: texto livre, "Adicionar produto" (fotos de UM produto) ou "Enviar nota" (fotos da nota fiscal), pela
 * Galeria ou pela Câmera do aparelho, e os estados da leitura — num modal aberto pelo FAB. Este componente fica
 * montado com o modal fechado: o texto, a fila de fotos e os uploads moram aqui e nada se perde ao fechar. Compacto
 * (campo de uma linha e os dois botões, um por linha) até a pessoa tocar no campo, digitar ou adicionar uma foto.
 */
export function SubmissionComposer({ submission, available, stale = false, onRefresh, open, onOpenChange, fabRef, backInterceptRef }: SubmissionComposerProps) {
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
    const noItems = status === "rascunho" && Boolean(submission?.semItens)

    // Fim da leitura gravando direto: fecha o modal (ver `closeAfterRead`; só a leitura aceita pelo servidor conta).
    const serverProcessing = status === "processando"
    const wasProcessing = useRef(serverProcessing)
    useEffect(() => {
        const before = { processing: wasProcessing.current }
        wasProcessing.current = serverProcessing
        if (open && closeAfterRead(before, { processing: serverProcessing, submission })) onOpenChange(false)
    }, [serverProcessing, submission, open, onOpenChange])

    // O voltar com a confirmação de descarte aberta (uma entrada só no histórico, a do modal) fecha só ela; com o
    // descarte pendente, nada fecha (a mesma trava do `ConfirmDialog`). Nos dois casos o modal fica e a entrada volta.
    useEffect(() => {
        if (!backInterceptRef) return
        backInterceptRef.current = () => {
            if (!confirmDiscard) return false
            if (!cancel.isPending) setConfirmDiscard(false)
            return true
        }
        return () => {
            backInterceptRef.current = null
        }
    }, [backInterceptRef, confirmDiscard, cancel.isPending])

    // Fechado sem conteúdo (por qualquer caminho: X, fora, Esc ou voltar), a próxima abertura mostra o envio compacto.
    const [seenOpen, setSeenOpen] = useState(open)
    if (seenOpen !== open) {
        setSeenOpen(open)
        if (!open && !hasContent && queued.length === 0) setExpanded(false)
    }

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

    const fab = submissionFabState({ processing, hasContent, uploading: queued.length > 0, needsAttention: status === "erro" || noItems })
    const footer =
        expanded && !processing ? (
            <>
                {submission && (
                    <Button type="button" variant="outline" className={ACTION_CLASS} disabled={locked || uploading} onClick={() => setConfirmDiscard(true)}>
                        Descartar envio
                    </Button>
                )}
                <Button type="button" className={ACTION_CLASS} disabled={locked || uploading || stale || !hasContent} onClick={submit}>
                    <Sparkles className="mr-2 h-4 w-4" aria-hidden />
                    Ler com IA
                </Button>
            </>
        ) : undefined

    return (
        <>
            <SubmissionFab ref={fabRef} state={fab} expanded={open} onOpen={() => onOpenChange(true)} />
            <ResponsivePanel open={open} onOpenChange={onOpenChange} title={PANTRY_MESSAGES.composerTitle} returnFocus={fabRef ? () => fabRef.current : undefined} footer={footer}>
                <SubmissionForm
                    texto={texto}
                    onTextoChange={setTexto}
                    expanded={expanded}
                    onExpand={() => setExpanded(true)}
                    processing={processing}
                    locked={locked}
                    stale={stale}
                    uploading={uploading}
                    readError={status === "erro"}
                    noItems={noItems}
                    unavailable={unavailable}
                    kind={kind}
                    summary={summary}
                    onRetry={submit}
                    onRefresh={onRefresh}
                    onAdd={addWithinLimit}
                    onReject={rejectPhoto}
                    picker={picker}
                />
            </ResponsivePanel>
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
        </>
    )
}
