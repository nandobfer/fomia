"use client"

import { useState } from "react"
import { Package } from "lucide-react"
import { withBasePath } from "@/lib/base-path"
import { cn } from "@/lib/utils"
import { coverOf } from "../photos"
import type { PantryItemDto } from "../types"

const SIZES = { xs: "h-10 w-10", sm: "h-12 w-12", lg: "h-20 w-20" } as const

/** Capa do item salvo (a foto marcada como capa, sob demanda); sem foto ou se ela não carrega, o ícone de embalagem. */
export function PantryItemThumbnail({ item, size = "sm" }: { item: PantryItemDto; size?: keyof typeof SIZES }) {
    const [broken, setBroken] = useState(false)
    const first = coverOf(item.fotos)?.id
    if (!first || broken)
        return (
            <span className={cn("flex shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground", SIZES[size])} data-testid="pantry-thumbnail-icon">
                <Package className={size === "lg" ? "h-8 w-8" : "h-5 w-5"} aria-hidden />
            </span>
        )
    // eslint-disable-next-line @next/next/no-img-element -- foto privada, servida pela API com a sessão da dona
    return <img src={withBasePath(`/api/despensa/itens/${item.id}/fotos/${first}`)} alt="" className={cn("shrink-0 rounded-md border object-cover", SIZES[size])} loading="lazy" decoding="async" onError={() => setBroken(true)} />
}
