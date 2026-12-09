"use client"

import { useId, useRef, useState, type ChangeEvent } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { Camera, ImageIcon, ImagePlus, Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * Escolha de fotos pela **Galeria** (vários arquivos) ou pela **Câmera** (foto na hora, câmera traseira no celular).
 * Componente genérico: confere tipo e tamanho e entrega os arquivos aceitos; quem usa envia e mostra as miniaturas.
 * Arquivo sem tipo informado pelo navegador (comum no HEIC) recebe o tipo pela extensão.
 */

export interface PhotoPickerItem {
    id: string
    name: string
    /** `null` = formato que o navegador não mostra (ex.: HEIC): aparece com ícone e nome. */
    previewUrl: string | null
    uploading?: boolean
}

export type PhotoRejection = "type" | "size"

interface PhotoPickerProps {
    label: string
    description?: string
    /** Tipos MIME aceitos (ex.: `image/jpeg`). */
    mimeTypes: readonly string[]
    maxBytes: number
    photos: readonly PhotoPickerItem[]
    onAdd: (files: File[]) => void
    onRemove: (id: string) => void
    onReject?: (file: File, reason: PhotoRejection) => void
    disabled?: boolean
    galleryLabel?: string
    cameraLabel?: string
    removeLabel?: (name: string) => string
    className?: string
}

const EXTENSION_TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif" }

/** Tipo do arquivo: o do navegador ou, sem ele, o da extensão. */
export function photoMimeType(file: File): string {
    if (file.type) return file.type
    const extension = file.name.split(".").pop()?.toLowerCase() ?? ""
    return EXTENSION_TYPES[extension] ?? ""
}

/** Separa os arquivos aceitos (com o tipo resolvido) dos recusados. */
export function screenPhotos(files: readonly File[], mimeTypes: readonly string[], maxBytes: number): { accepted: File[]; rejected: { file: File; reason: PhotoRejection }[] } {
    const accepted: File[] = []
    const rejected: { file: File; reason: PhotoRejection }[] = []
    for (const file of files) {
        const type = photoMimeType(file)
        if (!mimeTypes.includes(type)) rejected.push({ file, reason: "type" })
        else if (file.size > maxBytes) rejected.push({ file, reason: "size" })
        else accepted.push(file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified }))
    }
    return { accepted, rejected }
}

export function PhotoPicker({ label, description, mimeTypes, maxBytes, photos, onAdd, onRemove, onReject, disabled, galleryLabel = "Galeria", cameraLabel = "Câmera", removeLabel = (name) => `Remover ${name}`, className }: PhotoPickerProps) {
    const id = useId()
    const gallery = useRef<HTMLInputElement>(null)
    const camera = useRef<HTMLInputElement>(null)
    const [broken, setBroken] = useState<ReadonlySet<string>>(new Set())
    const accept = mimeTypes.join(",")

    const handle = (event: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ""
        if (!files.length) return
        const { accepted, rejected } = screenPhotos(files, mimeTypes, maxBytes)
        rejected.forEach(({ file, reason }) => onReject?.(file, reason))
        if (accepted.length) onAdd(accepted)
    }

    return (
        <div className={cn("flex flex-col gap-3", className)}>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <p id={`${id}-label`} className="text-sm font-medium">
                        {label}
                    </p>
                    {description && <p className="text-xs text-muted-foreground">{description}</p>}
                </div>
                <div className="flex gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => gallery.current?.click()}>
                        <ImagePlus className="mr-2 h-4 w-4" aria-hidden />
                        {galleryLabel}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => camera.current?.click()}>
                        <Camera className="mr-2 h-4 w-4" aria-hidden />
                        {cameraLabel}
                    </Button>
                </div>
                <input ref={gallery} type="file" accept={accept} multiple hidden aria-label={`${label}: ${galleryLabel}`} data-testid="photo-picker-gallery" onChange={handle} />
                <input ref={camera} type="file" accept={accept} capture="environment" hidden aria-label={`${label}: ${cameraLabel}`} data-testid="photo-picker-camera" onChange={handle} />
            </div>
            {photos.length > 0 && (
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6" aria-labelledby={`${id}-label`}>
                    <AnimatePresence initial={false}>
                        {photos.map((photo) => (
                            <motion.li key={photo.id} layout initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="group relative aspect-square overflow-hidden rounded-md border bg-muted">
                                {photo.previewUrl && !broken.has(photo.id) ? (
                                    // eslint-disable-next-line @next/next/no-img-element -- prévia local (blob) ou foto privada da API
                                    <img src={photo.previewUrl} alt={photo.name} className="h-full w-full object-cover" loading="lazy" onError={() => setBroken((current) => new Set(current).add(photo.id))} />
                                ) : (
                                    <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-muted-foreground">
                                        <ImageIcon className="h-5 w-5" aria-hidden />
                                        <span className="line-clamp-2 break-all text-xs">{photo.name}</span>
                                    </div>
                                )}
                                {photo.uploading && (
                                    <div className="absolute inset-0 flex items-center justify-center bg-background/70">
                                        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground motion-reduce:animate-none" aria-label="Enviando" />
                                    </div>
                                )}
                                {!photo.uploading && (
                                    <Button type="button" size="icon" variant="secondary" disabled={disabled} className="absolute right-1 top-1 h-7 w-7" aria-label={removeLabel(photo.name)} onClick={() => onRemove(photo.id)}>
                                        <X className="h-4 w-4" aria-hidden />
                                    </Button>
                                )}
                            </motion.li>
                        ))}
                    </AnimatePresence>
                </ul>
            )}
        </div>
    )
}
