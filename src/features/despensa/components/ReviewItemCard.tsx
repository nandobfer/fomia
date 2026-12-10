"use client"

import { useState } from "react"
import { AlertTriangle, ChevronRight, Info, Package, ScanBarcode } from "lucide-react"
import { Collapse } from "@/components/motion/Collapse"
import { Badge } from "@/components/ui/badge"
import { withBasePath } from "@/lib/base-path"
import { cn } from "@/lib/utils"
import { PANTRY_MESSAGES } from "../constants"
import type { MergeTarget } from "../merge"
import type { PantrySubmissionPhotoDto } from "../types"
import { formatPackaging, formatPackagingUnit } from "../units"
import { mergeTargetMessages, reviewDraftIssues, type ReviewDraft } from "./ReviewItemEditor"

const browserShows = (mediaType: string) => !mediaType.includes("heic") && !mediaType.includes("heif")

function Cover({ photo }: { photo: PantrySubmissionPhotoDto | undefined }) {
    const [broken, setBroken] = useState(false)
    if (!photo || broken || !browserShows(photo.mediaType))
        return (
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground">
                <Package className="h-5 w-5" aria-hidden />
            </span>
        )
    // eslint-disable-next-line @next/next/no-img-element -- foto privada, servida pela API com a sessão da dona
    return <img src={withBasePath(`/api/despensa/envio/fotos/${photo.id}`)} alt="" className="h-14 w-14 shrink-0 rounded-md border object-cover" loading="lazy" onError={() => setBroken(true)} />
}

interface ReviewItemCardProps {
    item: ReviewDraft
    photos: readonly PantrySubmissionPhotoDto[]
    mergeTarget: MergeTarget | null
    /** É o produto escaneado (selo "Produto escaneado"). */
    scanned?: boolean
    disabled?: boolean
    /** Recebe o próprio cartão: o foco volta a ele ao fechar a edição. */
    onOpen: (trigger: HTMLElement) => void
}

/** Cartão resumido de um item da conferência; tocar abre a edição completa. */
export function ReviewItemCard({ item, photos, mergeTarget, scanned = false, disabled, onOpen }: ReviewItemCardProps) {
    const issues = reviewDraftIssues(item)
    const title = item.nome.trim() || "Item sem nome"
    const cover = item.fotos.map((fotoId) => photos.find((photo) => photo.id === fotoId)).find(Boolean)
    const amount = item.quantidade !== null ? formatPackaging({ ...item, quantidade: item.quantidade }) : `— ${formatPackagingUnit(item)}`
    return (
        <button
            type="button"
            disabled={disabled}
            onClick={(event) => onOpen(event.currentTarget)}
            aria-label={`Editar ${title}`}
            data-invalid={issues.length > 0 || undefined}
            className={cn(
                "flex min-h-11 w-full min-w-0 items-start gap-3 rounded-lg border bg-card p-3 text-left shadow-sm transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                issues.length > 0 && "border-destructive bg-destructive/5",
            )}
        >
            <Cover photo={cover} />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="min-w-0 truncate font-medium">{title}</span>
                    {item.foraDaNota && <Badge variant="warning">{PANTRY_MESSAGES.notOnReceipt}</Badge>}
                    {scanned && (
                        <Badge variant="secondary" className="gap-1">
                            <ScanBarcode className="h-3 w-3" aria-hidden />
                            Produto escaneado
                        </Badge>
                    )}
                </span>
                <span className="text-sm text-muted-foreground">
                    {amount}
                    {item.marca ? ` · ${item.marca}` : ""}
                </span>
                <Collapse as="span" show={mergeTarget !== null}>
                    <span className="flex flex-col gap-1">
                        {mergeTarget &&
                            mergeTargetMessages(mergeTarget).map((message, index) => (
                                <span key={index} className={cn("flex items-center gap-1.5 text-xs", index === 0 ? "text-muted-foreground" : "font-medium text-foreground")}>
                                    {index === 0 ? <Info className="h-3.5 w-3.5 shrink-0" aria-hidden /> : <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                                    {message}
                                </span>
                            ))}
                    </span>
                </Collapse>
                <Collapse as="span" show={issues.length > 0}>
                    <span className="flex items-center gap-1.5 text-xs text-destructive">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        {issues.join(". ")}.
                    </span>
                </Collapse>
            </span>
            <ChevronRight className="mt-4 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
    )
}
