"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { AlertTriangle, Loader2, RotateCw, Sparkles } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { PhotoPicker, type PhotoPickerItem, type PhotoRejection } from "@/components/ui/photo-picker"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import { withBasePath } from "@/lib/base-path"
import { PANTRY_MESSAGES, PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES, type PantryScanPhotoRole } from "../constants"
import { useCameraVisionSettings } from "../hooks/useCameraVisionSettings"
import { useCancelPantrySubmission, useDiscardScannedProduct, useReadPantrySubmission, useRemovePantryPhoto } from "../hooks/usePantry"
import { browserShows, usePhotoUploadQueue } from "../hooks/usePhotoUploadQueue"
import type { ReviewItem } from "../schemas"
import { unknownScanFlow, unknownScanStep } from "../scanner/flow"
import { PANTRY_HREF } from "../scanner/routes"
import type { PantryItemDto, PantrySaveResultDto, PantrySubmissionDto } from "../types"
import { ReviewPanel } from "./ReviewPanel"

/** Aviso do produto novo salvo: "<nome> adicionado à despensa" ou "N itens adicionados à despensa". */
export const addedReviewMessage = (_result: PantrySaveResultDto, itens: readonly Pick<ReviewItem, "nome">[]) => (itens.length === 1 ? `${itens[0]!.nome} adicionado à despensa` : `${itens.length} itens adicionados à despensa`)

const ACTION = "h-11 w-full sm:w-auto md:h-9"
const rejectPhoto = (file: File, reason: PhotoRejection) => toast.error(`${file.name}: ${reason === "size" ? PANTRY_MESSAGES.photoTooLarge : PANTRY_MESSAGES.photoInvalidType}`)

interface ScannedUnknownSheetProps {
    codigo: string
    open: boolean
    submission: PantrySubmissionDto | null
    /** `null` enquanto a disponibilidade do agente carrega. */
    available: boolean | null
    /** A última atualização do envio falhou: a leitura não começa até ela voltar. */
    stale: boolean
    existing: readonly PantryItemDto[]
    categories: readonly string[]
    /** `saved`: produto salvo; `closed`: fechado (com o descarte confirmado, se havia algo). */
    onClose: (outcome: "saved" | "closed") => void
    /** Outro produto escaneado espera no envio: o painel passa a ser o dele. */
    onSwitch: (codigo: string) => void
}

type Confirm = { kind: "fotos" | "conferencia"; target: { id: string; revisao: number }; stayOpen?: boolean }

/**
 * Produto desconhecido (escaneador): fotos "Embalagem" e "Rótulo" (Galeria ou Câmera, pela mesma fila do envio), leitura
 * pelo Agente de Despensa e a conferência normal no próprio painel ("Adicionar"). As etapas vêm do envio aberto, então
 * sair da página e voltar retoma de onde parou.
 */
export function ScannedUnknownSheet({ codigo, open, submission, available, stale, existing, categories, onClose, onSwitch }: ScannedUnknownSheetProps) {
    const flow = unknownScanFlow(submission, codigo, available !== false)
    const mine = flow === "retomar" ? submission : flow === "novo" ? submission : null
    const step = flow === "retomar" ? unknownScanStep(submission) : "fotos"
    const { pending, progress, uploading, upload } = usePhotoUploadQueue(mine?.id ?? null)
    const removePhoto = useRemovePantryPhoto()
    const read = useReadPantrySubmission()
    const cancel = useCancelPantrySubmission()
    const discard = useDiscardScannedProduct()
    const [confirm, setConfirm] = useState<Confirm | null>(null)
    const cameraVision = useCameraVisionSettings()

    const scanned = flow === "retomar" ? (submission?.fotos ?? []).filter((foto) => foto.papel) : []
    const has = (papel: PantryScanPhotoRole) => scanned.some((foto) => foto.papel === papel)
    const reading = step === "lendo" || read.isPending
    const busy = reading || cancel.isPending || discard.isPending
    const canRead = has("embalagem") && has("rotulo") && !uploading && !busy && !stale && available !== false

    const pickerItems = (papel: PantryScanPhotoRole): PhotoPickerItem[] => [
        ...scanned.filter((foto) => foto.papel === papel).map((foto) => ({ id: foto.id, name: foto.nome || "Foto", previewUrl: browserShows(foto.mediaType) ? withBasePath(`/api/despensa/envio/fotos/${foto.id}`) : null })),
        ...pending.filter((item) => item.scan?.papel === papel).map((item) => ({ id: item.localId, name: item.name, previewUrl: item.previewUrl, uploading: true, progress: progress[item.localId] })),
    ]
    const picker = (papel: PantryScanPhotoRole, label: string, description: string) => (
        <PhotoPicker
            label={label}
            description={description}
            mimeTypes={PANTRY_PHOTO_MIME_TYPES}
            maxBytes={PANTRY_PHOTO_MAX_BYTES}
            photos={pickerItems(papel)}
            disabled={busy}
            // Embalagem e Rótulo são do produto: a tabela nutricional de perto entra como foto de perto.
            cameraSubject="produto"
            cameraVision={cameraVision}
            onAdd={(files) => upload(files, "embalagem", { codigoEscaneado: codigo, papel })}
            onRemove={(photoId) => removePhoto.mutate(photoId)}
            onReject={rejectPhoto}
        />
    )
    const startReading = () => {
        if (!submission || !canRead) return
        read.mutate({ texto: submission.texto, id: submission.id, revisao: submission.revisao })
    }

    /** Fechar: nada enviado fecha; fotos não lidas pedem o descarte delas; leitura ou conferência, o do envio. */
    const requestClose = () => {
        if (uploading || read.isPending || cancel.isPending || discard.isPending) return
        if (flow !== "retomar" || !submission) return onClose("closed")
        const target = { id: submission.id, revisao: submission.revisao }
        if (step === "lendo" || step === "conferencia") return setConfirm({ kind: "conferencia", target })
        if (scanned.length > 0) return setConfirm({ kind: "fotos", target })
        // Envio com o código mas sem fotos (todas removidas): limpa o código sem perguntar.
        discard.mutate(target, { onSuccess: () => onClose("closed") })
    }

    const notice = (text: string, extra?: ReactNode) => (
        <div className="flex flex-col gap-4" data-testid="scan-notice">
            <p role="status" className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                {text}
            </p>
            {extra}
        </div>
    )

    let body: ReactNode
    let footer: ReactNode = null
    if (flow === "envio-em-andamento")
        body = notice(
            "Há um envio em andamento na despensa (lendo, em conferência ou com erro). Conclua-o antes de cadastrar um produto novo. Produtos já cadastrados continuam podendo ser adicionados.",
            <Button asChild className={ACTION}>
                <Link href={PANTRY_HREF}>Ir para a despensa</Link>
            </Button>,
        )
    else if (flow === "indisponivel") body = notice(`${PANTRY_MESSAGES.agentUnavailable} Só produtos já cadastrados podem ser adicionados.`)
    else if (flow === "outro-pendente" && submission?.escaneado) {
        const pendente = submission.escaneado.codigo
        body = notice(
            `Termine o produto ${pendente} antes de escanear outro desconhecido.`,
            <>
                <Button type="button" className={ACTION} onClick={() => onSwitch(pendente)}>
                    Continuar o produto {pendente}
                </Button>
                {(submission.status === "rascunho" || submission.status === "erro") && (
                    <Button type="button" variant="outline" className={ACTION} onClick={() => setConfirm({ kind: "fotos", target: { id: submission.id, revisao: submission.revisao }, stayOpen: true })}>
                        Descartar as fotos do produto {pendente}
                    </Button>
                )}
            </>,
        )
    } else if (step === "conferencia" && submission)
        body = <ReviewPanel key={`${submission.id}-${submission.revisao}`} submission={submission} existing={existing} categories={categories} saveLabel="Adicionar" successToast={addedReviewMessage} onSaved={() => onClose("saved")} onCanceled={() => onClose("closed")} inPanel hideHeader />
    else if (reading)
        body = (
            <p role="status" className="flex items-center gap-3 py-6 text-sm" data-testid="scan-reading">
                <Loader2 className="h-5 w-5 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
                Lendo… isso pode levar alguns segundos.
            </p>
        )
    else {
        body = (
            <div className="flex flex-col gap-5">
                {step === "erro" && (
                    <p role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
                        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                        {PANTRY_MESSAGES.readFailed}
                    </p>
                )}
                {submission?.semItens && flow === "retomar" && <p role="status" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">{PANTRY_MESSAGES.noItems}</p>}
                {picker("embalagem", "Embalagem", "A frente do produto, com o nome e a marca.")}
                {picker("rotulo", "Rótulo", "A tabela nutricional ou os ingredientes.")}
                {uploading && <p className="text-xs text-muted-foreground">Aguarde as fotos terminarem de subir para ler ou descartar.</p>}
                {!uploading && !(has("embalagem") && has("rotulo")) && <p className="text-xs text-muted-foreground">Envie as duas fotos para ler com IA.</p>}
                {stale && <p className="text-xs text-muted-foreground">Atualize o envio para ler com IA.</p>}
            </div>
        )
        footer = (
            <Button type="button" className={ACTION} disabled={!canRead} onClick={startReading}>
                {step === "erro" ? <RotateCw className="mr-2 h-4 w-4" aria-hidden /> : <Sparkles className="mr-2 h-4 w-4" aria-hidden />}
                {step === "erro" ? "Tentar novamente" : "Ler com IA"}
            </Button>
        )
    }

    return (
        <>
            <ResponsivePanel open={open} onOpenChange={(next) => !next && requestClose()} mobile="fullscreen" className="md:max-w-2xl" title="Produto novo" description={`Código ${codigo}`} footer={footer}>
                <div className="flex min-h-full flex-col" data-testid="scanned-unknown-sheet">
                    {body}
                </div>
            </ResponsivePanel>
            <ConfirmDialog
                open={confirm?.kind === "fotos"}
                onOpenChange={(next) => !next && setConfirm(null)}
                title="Descartar as fotos deste produto?"
                description="Só as fotos deste produto saem do envio; o resto fica."
                confirmLabel="Descartar"
                cancelLabel="Voltar"
                variant="destructive"
                touch
                pending={discard.isPending}
                onConfirm={() => {
                    if (confirm?.kind !== "fotos") return
                    discard.mutate(confirm.target, { onSuccess: () => { if (!confirm.stayOpen) onClose("closed") }, onSettled: () => setConfirm(null) })
                }}
            />
            <ConfirmDialog
                open={confirm?.kind === "conferencia"}
                onOpenChange={(next) => !next && setConfirm(null)}
                title="Descartar a conferência?"
                description="Nada será gravado e as fotos do envio serão apagadas."
                confirmLabel="Descartar"
                cancelLabel="Voltar"
                variant="destructive"
                touch
                pending={cancel.isPending}
                onConfirm={() => {
                    if (confirm?.kind !== "conferencia") return
                    cancel.mutate(confirm.target, { onSuccess: () => onClose("closed"), onSettled: () => setConfirm(null) })
                }}
            />
        </>
    )
}
