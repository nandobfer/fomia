"use client"

import Link from "next/link"
import { Package, ReceiptText, ScanBarcode } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Collapse } from "@/components/motion/Collapse"
import { TextSwap } from "@/components/motion/PresenceSwap"
import type { PhotoRejection } from "@/components/ui/photo-picker"
import type { CameraVisionConfig } from "@/lib/camera-vision/models"
import type { PantryPhotoKind } from "../constants"
import { PANTRY_SCANNER_HREF } from "../scanner/routes"
import { PhotoSourceMenu } from "./PhotoSourceMenu"

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** Resumo do rascunho no envio fechado: "Rascunho: 2 fotos · texto · 1 enviando"; `null` sem conteúdo. */
export function draftSummary({ photos, hasText, uploading }: { photos: number; hasText: boolean; uploading: number }): string | null {
    const parts = [photos > 0 ? plural(photos, "foto", "fotos") : null, hasText ? "texto" : null, uploading > 0 ? `${plural(uploading, "foto enviando", "fotos enviando")}` : null].filter(Boolean)
    return parts.length ? `Rascunho: ${parts.join(" · ")}` : null
}

interface ComposerCompactProps {
    summary: string | null
    disabled: boolean
    /** Reconhecimento da câmera (Integrações › Agentes › Câmera da foto); `null` desligado. */
    cameraVision?: CameraVisionConfig | null
    onAdd: (files: File[], tipo: PantryPhotoKind) => void
    onReject: (file: File, reason: PhotoRejection) => void
}

/**
 * Parte de baixo do envio fechado: atalhos de foto (Galeria/Câmera), o "Escaneador" e o resumo do rascunho. No celular
 * o Escaneador fica numa linha própria (três botões em 360 px cortariam "Nota fiscal"); a partir de `sm`, na mesma
 * linha. Ele nunca fica desabilitado: produtos já cadastrados se adicionam mesmo sem o agente.
 */
export function ComposerCompact({ summary, disabled, cameraVision = null, onAdd, onReject }: ComposerCompactProps) {
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                <PhotoSourceMenu label="Nota fiscal" section="Nota fiscal" icon={<ReceiptText className="h-4 w-4" aria-hidden />} disabled={disabled} cameraSubject="nota" cameraVision={cameraVision} onAdd={(files) => onAdd(files, "nota")} onReject={onReject} />
                <PhotoSourceMenu label="Embalagem" section="Embalagens" icon={<Package className="h-4 w-4" aria-hidden />} disabled={disabled} cameraSubject="produto" cameraVision={cameraVision} onAdd={(files) => onAdd(files, "embalagem")} onReject={onReject} />
                <Button asChild variant="outline" className="h-11 basis-full sm:basis-auto sm:flex-1 md:h-9">
                    <Link href={PANTRY_SCANNER_HREF}>
                        <ScanBarcode className="h-4 w-4" aria-hidden />
                        <span className="truncate">Escaneador</span>
                    </Link>
                </Button>
            </div>
            <Collapse show={summary !== null} className="-mt-2 pt-2">
                <p className="text-xs text-muted-foreground">
                    <TextSwap value={summary ?? ""} />
                </p>
            </Collapse>
        </div>
    )
}
