"use client"

import { AlertTriangle, Loader2, Pencil, Sparkles } from "lucide-react"
import { toast } from "sonner"
import { Collapse } from "@/components/motion/Collapse"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { Button } from "@/components/ui/button"
import { PhotoPicker, type PhotoPickerItem } from "@/components/ui/photo-picker"
import { withBasePath } from "@/lib/base-path"
import { PANTRY_MESSAGES, PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES, PANTRY_PRODUCT_PHOTOS_MAX, photoRejectionMessage, photosOverLimitMessage } from "../../constants"
import { draftItem, type DeparaDraft } from "../../depara-choices"
import { browserShows, type PendingUpload } from "../../hooks/usePhotoUploadQueue"
import type { DeparaReadingDto, PantrySubmissionPhotoDto } from "../../types"
import { formatPackaging } from "../../units"

interface DeparaNewProductProps {
    descricao: string
    photos: readonly PantrySubmissionPhotoDto[]
    pending: readonly PendingUpload[]
    progress: Readonly<Record<string, number>>
    reading: DeparaReadingDto | null
    /** Pediu a leitura e espera o resultado. */
    aguardando: boolean
    draft: DeparaDraft | null
    disabled?: boolean
    onAddPhotos: (files: File[]) => void
    onRemovePhoto: (id: string) => void
    onRead: () => void
    onEdit: (trigger: HTMLElement) => void
}

/**
 * Produto novo de um item da nota: foto obrigatória (Galeria ou Câmera; o código de barras é lido no aparelho), "Ler
 * com IA" e o resultado (nome do rótulo, quantidade da nota) para conferir no editor da conferência. O produto só é
 * criado ao concluir a nota.
 */
export function DeparaNewProduct({ descricao, photos, pending, progress, reading, aguardando, draft, disabled, onAddPhotos, onRemovePhoto, onRead, onEdit }: DeparaNewProductProps) {
    const items: PhotoPickerItem[] = [
        ...photos.map((photo) => ({ id: photo.id, name: photo.nome || "Foto", previewUrl: browserShows(photo.mediaType) ? withBasePath(`/api/despensa/envio/fotos/${photo.id}`) : null })),
        ...pending.map((item) => ({ id: item.localId, name: item.name, previewUrl: item.previewUrl, uploading: true, progress: progress[item.localId] })),
    ]
    const lendo = reading?.status === "processando" || (aguardando && !reading)
    const full = items.length >= PANTRY_PRODUCT_PHOTOS_MAX
    const ready = draft ? draftItem(draft) !== null : false
    const state = lendo ? "lendo" : draft ? "pronto" : reading?.status === "vazio" ? "vazio" : reading?.status === "erro" ? "erro" : "fotos"
    return (
        <div className="flex min-w-0 flex-col gap-3 rounded-md border border-dashed p-3" data-testid="depara-new-product">
            <PhotoPicker
                label="Fotos do produto novo"
                description={`Frente, rótulo ou código de barras de "${descricao}". Obrigatório.`}
                mimeTypes={PANTRY_PHOTO_MIME_TYPES}
                maxBytes={PANTRY_PHOTO_MAX_BYTES}
                photos={items}
                disabled={disabled || lendo}
                addDisabled={full}
                onAdd={(files) => {
                    const room = Math.max(0, PANTRY_PRODUCT_PHOTOS_MAX - items.length)
                    if (files.length > room) toast.warning(photosOverLimitMessage(files.length - room, PANTRY_PRODUCT_PHOTOS_MAX))
                    if (room > 0) onAddPhotos(files.slice(0, room))
                }}
                onRemove={onRemovePhoto}
                onReject={(file, reason) => toast.error(photoRejectionMessage(file, reason))}
            />
            <div aria-live="polite">
                <PresenceSwap swapKey={state}>
                    {state === "lendo" ? (
                        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                            <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
                            Lendo o produto…
                        </p>
                    ) : state === "pronto" && draft ? (
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                            <p className="min-w-0 text-sm">
                                <span className="font-medium">{draft.nome.trim() || "Produto sem nome"}</span>
                                {draft.quantidade !== null && <span className="text-muted-foreground"> · {formatPackaging({ ...draft, quantidade: draft.quantidade })}</span>}
                            </p>
                            <Button type="button" variant={ready ? "outline" : "default"} className="h-11 md:h-8" disabled={disabled} onClick={(event) => onEdit(event.currentTarget)}>
                                <Pencil className="mr-1 h-4 w-4" aria-hidden />
                                {ready ? "Conferir produto" : "Completar produto"}
                            </Button>
                        </div>
                    ) : state === "vazio" || state === "erro" ? (
                        <p className="flex items-center gap-1.5 text-sm text-destructive" role="alert">
                            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                            {state === "vazio" ? PANTRY_MESSAGES.noItems : PANTRY_MESSAGES.readFailed}
                        </p>
                    ) : (
                        <span />
                    )}
                </PresenceSwap>
            </div>
            <Collapse show={!lendo && !draft}>
                <Button type="button" className="h-11 w-full sm:w-auto md:h-9" disabled={disabled || photos.length === 0 || pending.length > 0} onClick={onRead}>
                    <Sparkles className="mr-2 h-4 w-4" aria-hidden />
                    {state === "vazio" || state === "erro" ? "Ler de novo" : "Ler com IA"}
                </Button>
            </Collapse>
            <Collapse show={photos.length === 0 && pending.length === 0}>
                <p className="text-xs text-muted-foreground">{PANTRY_MESSAGES.deparaPhotoRequired}</p>
            </Collapse>
        </div>
    )
}
