"use client"

import { useRef, type ReactNode } from "react"
import { Camera, ImagePlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { usePhotoInputs, type PhotoRejection } from "@/components/ui/photo-picker"
import type { CameraSubject, CameraVisionConfig } from "@/lib/camera-vision/models"
import { PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES } from "../constants"

interface PhotoSourceMenuProps {
    /** Texto do botão ("Nota fiscal", "Embalagem"). */
    label: string
    /** Nome da seção no envio expandido ("Nota fiscal", "Embalagens"): nomeia os inputs igual ao `PhotoPicker`. */
    section: string
    icon: ReactNode
    disabled?: boolean
    /** O que a câmera fotografa (a nota tenta endireitar). */
    cameraSubject?: CameraSubject
    cameraVision?: CameraVisionConfig | null
    onAdd: (files: File[]) => void
    onReject: (file: File, reason: PhotoRejection) => void
}

/**
 * Atalho do envio fechado: abre um menu com Galeria e Câmera e já entrega as fotos escolhidas. Os inputs ficam fora do
 * menu (o menu fecha ao escolher, os inputs continuam montados) e a triagem é a mesma do `PhotoPicker`.
 */
export function PhotoSourceMenu({ label, section, icon, disabled, cameraSubject, cameraVision, onAdd, onReject }: PhotoSourceMenuProps) {
    const { openGallery, openCamera, inputs } = usePhotoInputs({ label: section, mimeTypes: PANTRY_PHOTO_MIME_TYPES, maxBytes: PANTRY_PHOTO_MAX_BYTES, onAdd, onReject, cameraSubject, cameraVision })
    // O item do menu some ao escolher: o foco volta ao botão que abriu o menu quando a câmera fecha.
    const trigger = useRef<HTMLButtonElement>(null)
    return (
        <div className="min-w-0 flex-1">
            <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild disabled={disabled}>
                    <Button ref={trigger} type="button" variant="outline" className="h-11 w-full md:h-9">
                        {icon}
                        <span className="truncate">{label}</span>
                    </Button>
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
                </DropdownMenuContent>
            </DropdownMenu>
            {inputs}
        </div>
    )
}
