"use client"

import type { ReactNode } from "react"
import { Camera, ImagePlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { usePhotoInputs, type PhotoRejection } from "@/components/ui/photo-picker"
import { PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES } from "../constants"

interface PhotoSourceMenuProps {
    /** Texto do botão ("Adicionar produto", "Enviar nota"). */
    label: string
    /** Nome da seção no envio expandido ("Produto", "Nota fiscal"): nomeia os inputs igual ao `PhotoPicker`. */
    section: string
    icon: ReactNode
    disabled?: boolean
    /** Id do texto que explica por que o botão está desabilitado. */
    describedBy?: string
    onAdd: (files: File[]) => void
    onReject: (file: File, reason: PhotoRejection) => void
}

/**
 * Botão do envio fechado: abre um menu com Galeria e Câmera (a câmera nativa do aparelho) e já entrega as fotos
 * escolhidas. Os inputs ficam fora do menu (o menu fecha ao escolher, os inputs continuam montados) e a triagem é a
 * mesma do `PhotoPicker`.
 */
export function PhotoSourceMenu({ label, section, icon, disabled, describedBy, onAdd, onReject }: PhotoSourceMenuProps) {
    const { openGallery, openCamera, inputs } = usePhotoInputs({ label: section, mimeTypes: PANTRY_PHOTO_MIME_TYPES, maxBytes: PANTRY_PHOTO_MAX_BYTES, onAdd, onReject })
    return (
        <div className="min-w-0 flex-1">
            <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild disabled={disabled}>
                    <Button type="button" variant="outline" className="h-11 w-full md:h-9" aria-describedby={describedBy}>
                        {icon}
                        <span className="truncate">{label}</span>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-44">
                    <DropdownMenuItem className="min-h-11" onSelect={openGallery}>
                        <ImagePlus className="h-4 w-4" aria-hidden />
                        Galeria
                    </DropdownMenuItem>
                    <DropdownMenuItem className="min-h-11" onSelect={openCamera}>
                        <Camera className="h-4 w-4" aria-hidden />
                        Câmera
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            {inputs}
        </div>
    )
}
