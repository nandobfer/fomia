"use client"

import { useId, useRef, useState, type ChangeEvent, type ReactNode } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { Camera, ImageIcon, ImagePlus, Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CameraCapture } from "@/components/ui/camera-capture"
import { cameraSupportError } from "@/lib/camera"
import type { CameraSubject, CameraVisionConfig } from "@/lib/camera-vision/models"
import { cn } from "@/lib/utils"

/**
 * Escolha de fotos pela **Galeria** (vários arquivos) ou pela **Câmera** (foto na hora, sempre começando na traseira).
 * Componente genérico: confere tipo e tamanho e entrega os arquivos aceitos; quem usa envia e mostra as miniaturas.
 * Arquivo sem tipo informado pelo navegador (comum no HEIC) recebe o tipo pela extensão.
 */

export interface PhotoPickerItem {
    id: string
    name: string
    /** `null` = formato que o navegador não mostra (ex.: HEIC): aparece com ícone e nome. */
    previewUrl: string | null
    uploading?: boolean
    /** Fração já enviada (0 a 1) enquanto `uploading`; sem ela, o indicador gira sem percentual. */
    progress?: number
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
    /** O que a câmera fotografa (a nota tenta endireitar). */
    cameraSubject?: CameraSubject
    /** Reconhecimento na câmera; sem ele, foto manual da área visível. */
    cameraVision?: CameraVisionConfig | null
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

/** Percentual mostrado sobre a miniatura (0 a 100, inteiro). */
export const uploadPercent = (progress: number) => Math.min(100, Math.max(0, Math.round(progress * 100)))

interface PhotoInputsOptions {
    /** Nome dos inputs para leitor de tela ("<label>: Galeria"). */
    label: string
    mimeTypes: readonly string[]
    maxBytes: number
    onAdd: (files: File[]) => void
    onReject?: (file: File, reason: PhotoRejection) => void
    galleryLabel?: string
    cameraLabel?: string
    cameraSubject?: CameraSubject
    cameraVision?: CameraVisionConfig | null
    /** A Galeria aceita vários arquivos (padrão); `false` = um só (ex.: a foto de um item). */
    multiple?: boolean
}

/**
 * Inputs de arquivo da Galeria (vários) e da Câmera, com a mesma triagem de tipo e tamanho. Ponto único: o
 * `PhotoPicker` e qualquer atalho que abra a Galeria ou a Câmera de fora dele usam este hook.
 *
 * A Câmera abre a câmera própria (`CameraCapture`), que sempre começa na traseira: o `capture="environment"` do input
 * não escolhe a lente no Android (o app de câmera reabre na última usada). Sem `getUserMedia` ou fora de HTTPS, e no
 * botão "Usar câmera do aparelho" da câmera própria, o input nativo continua sendo a reserva.
 */
export function usePhotoInputs({ label, mimeTypes, maxBytes, onAdd, onReject, galleryLabel = "Galeria", cameraLabel = "Câmera", cameraSubject = "produto", cameraVision = null, multiple = true }: PhotoInputsOptions): { openGallery: () => void; openCamera: (returnFocus?: () => HTMLElement | null) => void; inputs: ReactNode } {
    const gallery = useRef<HTMLInputElement>(null)
    const camera = useRef<HTMLInputElement>(null)
    const [cameraOpen, setCameraOpen] = useState(false)
    // Cada abertura monta uma câmera nova: nenhuma lente escolhida antes sobrevive ao fechar.
    const [cameraSession, setCameraSession] = useState(0)
    /** Quem abriu a câmera recebe o foco de volta ao fechar (o botão Câmera ou o botão do menu do atalho). */
    const [cameraReturnFocus, setCameraReturnFocus] = useState<(() => HTMLElement | null) | undefined>(undefined)
    const accept = mimeTypes.join(",")

    const deliver = (files: File[]) => {
        if (!files.length) return
        const { accepted, rejected } = screenPhotos(files, mimeTypes, maxBytes)
        rejected.forEach(({ file, reason }) => onReject?.(file, reason))
        if (accepted.length) onAdd(accepted)
    }

    const handle = (event: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ""
        deliver(files)
    }

    const openNativeCamera = () => camera.current?.click()

    return {
        openGallery: () => gallery.current?.click(),
        openCamera: (returnFocus) => {
            if (cameraSupportError()) {
                openNativeCamera()
                return
            }
            setCameraReturnFocus(() => returnFocus)
            setCameraSession((current) => current + 1)
            setCameraOpen(true)
        },
        inputs: (
            <>
                <input ref={gallery} type="file" accept={accept} multiple={multiple} hidden aria-label={`${label}: ${galleryLabel}`} data-testid="photo-picker-gallery" onChange={handle} />
                <input ref={camera} type="file" accept={accept} capture="environment" hidden aria-label={`${label}: ${cameraLabel}`} data-testid="photo-picker-camera" onChange={handle} />
                <CameraCapture
                    key={cameraSession}
                    open={cameraOpen}
                    label={label}
                    maxBytes={maxBytes}
                    subject={cameraSubject}
                    vision={cameraVision}
                    onCapture={(file) => {
                        setCameraOpen(false)
                        deliver([file])
                    }}
                    onClose={() => setCameraOpen(false)}
                    returnFocus={cameraReturnFocus}
                    onFallback={() => {
                        setCameraOpen(false)
                        openNativeCamera()
                    }}
                />
            </>
        ),
    }
}

/** Altura de toque dos botões: 44 px no celular, compacta a partir de `md`. */
export const PHOTO_PICKER_BUTTON_CLASS = "h-11 md:h-8"

export function PhotoPicker({ label, description, mimeTypes, maxBytes, photos, onAdd, onRemove, onReject, disabled, galleryLabel = "Galeria", cameraLabel = "Câmera", removeLabel = (name) => `Remover ${name}`, className, cameraSubject, cameraVision }: PhotoPickerProps) {
    const id = useId()
    const [broken, setBroken] = useState<ReadonlySet<string>>(new Set())
    const { openGallery, openCamera, inputs } = usePhotoInputs({ label, mimeTypes, maxBytes, onAdd, onReject, galleryLabel, cameraLabel, cameraSubject, cameraVision })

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
                    <Button type="button" size="sm" variant="outline" className={PHOTO_PICKER_BUTTON_CLASS} disabled={disabled} onClick={openGallery}>
                        <ImagePlus className="mr-2 h-4 w-4" aria-hidden />
                        {galleryLabel}
                    </Button>
                    <Button type="button" size="sm" variant="outline" className={PHOTO_PICKER_BUTTON_CLASS} disabled={disabled} onClick={(event) => {
                        const button = event.currentTarget
                        openCamera(() => button)
                    }}>
                        <Camera className="mr-2 h-4 w-4" aria-hidden />
                        {cameraLabel}
                    </Button>
                </div>
                {inputs}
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
                                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/70">
                                        {photo.progress === undefined ? (
                                            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground motion-reduce:animate-none" aria-label="Enviando" />
                                        ) : (
                                            <>
                                                <span className="text-xs font-medium tabular-nums text-foreground" role="status" aria-label={`Enviando ${uploadPercent(photo.progress)}%`}>
                                                    {uploadPercent(photo.progress)}%
                                                </span>
                                                <span className="h-1 w-3/4 overflow-hidden rounded-full bg-muted" aria-hidden>
                                                    <span className="block h-full bg-primary transition-[width]" style={{ width: `${uploadPercent(photo.progress)}%` }} />
                                                </span>
                                            </>
                                        )}
                                    </div>
                                )}
                                {!photo.uploading && (
                                    <Button type="button" size="icon" variant="secondary" disabled={disabled} className="absolute right-0 top-0 h-11 w-11 bg-transparent p-0 hover:bg-transparent" aria-label={removeLabel(photo.name)} onClick={() => onRemove(photo.id)}>
                                        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-secondary">
                                            <X className="h-4 w-4" aria-hidden />
                                        </span>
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
