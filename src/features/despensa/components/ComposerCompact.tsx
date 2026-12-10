"use client"

import { Package, ReceiptText } from "lucide-react"
import { Collapse } from "@/components/motion/Collapse"
import { TextSwap } from "@/components/motion/PresenceSwap"
import type { PhotoRejection } from "@/components/ui/photo-picker"
import type { PantryPhotoKind } from "../constants"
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
    onAdd: (files: File[], tipo: PantryPhotoKind) => void
    onReject: (file: File, reason: PhotoRejection) => void
}

/** Parte de baixo do envio fechado: atalhos de foto (Galeria/Câmera) e o resumo do rascunho. */
export function ComposerCompact({ summary, disabled, onAdd, onReject }: ComposerCompactProps) {
    return (
        <div className="flex flex-col gap-2">
            <div className="flex gap-2">
                <PhotoSourceMenu label="Nota fiscal" section="Nota fiscal" icon={<ReceiptText className="h-4 w-4" aria-hidden />} disabled={disabled} onAdd={(files) => onAdd(files, "nota")} onReject={onReject} />
                <PhotoSourceMenu label="Embalagem" section="Embalagens" icon={<Package className="h-4 w-4" aria-hidden />} disabled={disabled} onAdd={(files) => onAdd(files, "embalagem")} onReject={onReject} />
            </div>
            <Collapse show={summary !== null} className="-mt-2 pt-2">
                <p className="text-xs text-muted-foreground">
                    <TextSwap value={summary ?? ""} />
                </p>
            </Collapse>
        </div>
    )
}
