"use client"

import { useRef, useState } from "react"
import { useMutationState } from "@tanstack/react-query"
import axios from "axios"
import { Camera, ImagePlus, Loader2, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { uploadPercent, usePhotoInputs, type PhotoRejection } from "@/components/ui/photo-picker"
import { apiErrorCode, apiErrorMessage } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { PANTRY_ITEM_PHOTO_MIME_TYPES, PANTRY_MESSAGES, PANTRY_PHOTO_MAX_BYTES, photoRejectionMessage, removeItemPhotoQuestion } from "../constants"
import { useCameraVisionSettings } from "../hooks/useCameraVisionSettings"
import { pantryItemPhotoMutationKey, useAddPantryItemPhoto, useRemovePantryItemPhoto } from "../hooks/usePantry"
import type { PantryItemDto } from "../types"
import { PantryItemThumbnail } from "./PantryItemThumbnail"

export const ITEM_PHOTO_LABELS = { change: "Trocar foto do produto", add: "Adicionar foto do produto", remove: "Remover foto" } as const

/** 404 do item (removido em outra aba); a foto que sumiu tem código próprio e não fecha o painel. */
const itemGone = (error: unknown) => axios.isAxiosError(error) && error.response?.status === 404 && apiErrorCode(error) !== "PHOTO_NOT_FOUND"

interface PantryItemPhotoButtonProps {
    item: PantryItemDto
    /** Item devolvido pelo servidor depois de trocar ou remover a foto: o painel aberto mostra na hora. */
    onItemChange: (item: PantryItemDto) => void
    /** O item saiu da despensa (404): o painel fecha e a lista é relida. */
    onItemGone: () => void
}

const UPLOAD_FAILED = "Não foi possível enviar a foto."

/**
 * Capa do painel do item como alvo de toque: abre Galeria e Câmera (o mesmo `usePhotoInputs` do envio, uma foto só, só
 * formatos que o navegador mostra) e, com foto, "Remover foto" (com confirmação). A foto escolhida vira a capa; as
 * anteriores ficam guardadas. Enquanto envia, a capa atual continua com o indicador por cima e o botão fica desativado
 * (também num painel reaberto no meio do envio); falha mantém a capa e mostra no próprio painel o aviso com "Tentar de
 * novo" (o mesmo arquivo). Cancelar a Galeria ou a Câmera não entrega arquivo: nada acontece.
 */
export function PantryItemPhotoButton({ item, onItemChange, onItemGone }: PantryItemPhotoButtonProps) {
    const trigger = useRef<HTMLButtonElement>(null)
    const add = useAddPantryItemPhoto({ onItemChange })
    const remove = useRemovePantryItemPhoto()
    const cameraVision = useCameraVisionSettings()
    const [progress, setProgress] = useState<number | null>(null)
    const [confirmRemove, setConfirmRemove] = useState(false)
    /** Último envio que falhou: o aviso e o "Tentar de novo" ficam dentro do painel, alcançáveis pelo teclado. */
    const [failed, setFailed] = useState<{ file: File; message: string } | null>(null)
    // Trava síncrona: dois arquivos entregues no mesmo toque nunca geram dois envios.
    const sending = useRef(false)
    /** Envio deste item ainda em andamento, inclusive o começado por um painel já fechado. */
    const pendingElsewhere = useMutationState({ filters: { mutationKey: pantryItemPhotoMutationKey, status: "pending", predicate: (mutation) => (mutation.state.variables as { id?: string } | undefined)?.id === item.id } }).length > 0
    const cover = item.fotos[0] ?? null
    const uploading = progress !== null || pendingElsewhere
    const busy = uploading || remove.isPending

    const upload = (file: File) => {
        if (sending.current || pendingElsewhere) return
        sending.current = true
        setFailed(null)
        setProgress(0)
        add.mutate(
            { id: item.id, file, onProgress: setProgress },
            {
                onError: (error) => {
                    const message = apiErrorMessage(error, UPLOAD_FAILED)
                    toast.error(message)
                    if (itemGone(error)) onItemGone()
                    else setFailed({ file, message })
                },
                onSettled: () => {
                    sending.current = false
                    setProgress(null)
                },
            },
        )
    }

    const { openGallery, openCamera, inputs } = usePhotoInputs({
        label: "Foto do produto",
        mimeTypes: PANTRY_ITEM_PHOTO_MIME_TYPES,
        maxBytes: PANTRY_PHOTO_MAX_BYTES,
        multiple: false,
        cameraSubject: "produto",
        cameraVision,
        onAdd: (files) => files[0] && upload(files[0]),
        onReject: (file: File, reason: PhotoRejection) => toast.error(photoRejectionMessage(file, reason, PANTRY_MESSAGES.itemPhotoInvalidType)),
    })

    const confirmRemoval = () => {
        if (!cover) return
        remove.mutate(
            { id: item.id, fotoId: cover },
            {
                onSuccess: (next) => {
                    setConfirmRemove(false)
                    onItemChange(next)
                },
                onError: (error) => {
                    setConfirmRemove(false)
                    toast.error(apiErrorMessage(error, "Não foi possível remover a foto."))
                    if (itemGone(error)) onItemGone()
                },
            },
        )
    }

    return (
        <div className="flex min-w-0 items-center gap-3">
            <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild disabled={busy}>
                    <button
                        ref={trigger}
                        type="button"
                        aria-label={cover ? ITEM_PHOTO_LABELS.change : ITEM_PHOTO_LABELS.add}
                        aria-busy={busy || undefined}
                        className="group relative h-20 w-20 shrink-0 cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-default"
                        data-testid="pantry-item-photo"
                    >
                        <PresenceSwap swapKey={cover ?? "sem-foto"}>
                            {/* Capa nova (ou volta do ícone) monta outra miniatura: uma capa que falhou não esconde a próxima. */}
                            <PantryItemThumbnail key={cover ?? "sem-foto"} item={item} size="lg" />
                        </PresenceSwap>
                        {uploading ? (
                            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-md bg-background/70">
                                {progress !== null && progress > 0 ? (
                                    <>
                                        <span className="text-xs font-medium tabular-nums text-foreground" role="status" aria-label={`Enviando ${uploadPercent(progress)}%`}>
                                            {uploadPercent(progress)}%
                                        </span>
                                        <span className="h-1 w-3/4 overflow-hidden rounded-full bg-muted" aria-hidden>
                                            <span className="block h-full bg-primary transition-[width]" style={{ width: `${uploadPercent(progress)}%` }} />
                                        </span>
                                    </>
                                ) : (
                                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground motion-reduce:animate-none" role="status" aria-label="Enviando" />
                                )}
                            </span>
                        ) : (
                            <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border bg-background/80 text-foreground shadow-sm group-hover:bg-background" aria-hidden>
                                <Camera className="h-4 w-4" />
                            </span>
                        )}
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-44">
                    <DropdownMenuItem className="min-h-11" onSelect={openGallery}>
                        <ImagePlus className="h-4 w-4" aria-hidden />
                        Galeria
                    </DropdownMenuItem>
                    <DropdownMenuItem className="min-h-11" onSelect={() => openCamera(() => trigger.current)}>
                        <Camera className="h-4 w-4" aria-hidden />
                        Câmera
                    </DropdownMenuItem>
                    {cover && (
                        <DropdownMenuItem className="min-h-11 text-destructive focus:text-destructive" onSelect={() => setConfirmRemove(true)}>
                            <Trash2 className="h-4 w-4" aria-hidden />
                            {ITEM_PHOTO_LABELS.remove}
                        </DropdownMenuItem>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            {failed && !uploading && (
                <div role="alert" className="flex min-w-0 flex-col items-start gap-1" data-testid="pantry-item-photo-error">
                    <p className="text-sm text-destructive">{failed.message}</p>
                    <Button type="button" variant="outline" size="sm" className="h-11 md:h-8" onClick={() => upload(failed.file)}>
                        Tentar de novo
                    </Button>
                </div>
            )}
            {inputs}
            <ConfirmDialog
                open={confirmRemove}
                onOpenChange={setConfirmRemove}
                title={removeItemPhotoQuestion(item.nome)}
                description={item.fotos.length > 1 ? "A próxima foto guardada passa a ser a capa." : "O produto fica sem foto."}
                confirmLabel="Remover"
                cancelLabel="Cancelar"
                variant="destructive"
                touch
                pending={remove.isPending}
                onConfirm={confirmRemoval}
            />
        </div>
    )
}
