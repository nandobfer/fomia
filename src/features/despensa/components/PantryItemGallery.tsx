"use client"

import { useState } from "react"
import axios from "axios"
import { AnimatePresence, motion } from "framer-motion"
import { Package, Star } from "lucide-react"
import { toast } from "sonner"
import { popIn } from "@/components/motion/presets"
import { Button } from "@/components/ui/button"
import { apiErrorCode, apiErrorMessage } from "@/lib/api"
import { withBasePath } from "@/lib/base-path"
import { cn } from "@/lib/utils"
import { useSetPantryCover } from "../hooks/usePantry"
import type { PantryItemDto } from "../types"

/** 404 do item (removido em outra aba); a foto que sumiu tem código próprio e não fecha o painel. */
const itemGone = (error: unknown) => axios.isAxiosError(error) && error.response?.status === 404 && apiErrorCode(error) !== "PHOTO_NOT_FOUND"

function GalleryPhoto({ itemId, fotoId, name }: { itemId: string; fotoId: string; name: string }) {
    const [broken, setBroken] = useState(false)
    if (broken)
        return (
            <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                <Package className="h-5 w-5" aria-hidden />
            </span>
        )
    // eslint-disable-next-line @next/next/no-img-element -- foto privada, servida pela API com a sessão da dona
    return <img src={withBasePath(`/api/despensa/itens/${itemId}/fotos/${fotoId}`)} alt={name} className="h-full w-full object-cover" loading="lazy" decoding="async" onError={() => setBroken(true)} />
}

interface PantryItemGalleryProps {
    item: PantryItemDto
    /** Item devolvido depois de trocar a capa: o painel aberto mostra na hora. */
    onItemChange: (item: PantryItemDto) => void
    /** O item saiu da despensa (404): o painel fecha e a lista é relida. */
    onItemGone: () => void
}

/**
 * Faixa com TODAS as fotos do item salvo (aparece com duas ou mais): a capa leva o selo "Capa" e as outras, o botão
 * "Usar como capa" (`PUT /despensa/itens/{id}/capa`). A capa em destaque é a do topo do painel.
 */
export function PantryItemGallery({ item, onItemChange, onItemGone }: PantryItemGalleryProps) {
    const setCover = useSetPantryCover({ onItemChange })
    if (item.fotos.length < 2) return null
    return (
        <section className="flex min-w-0 flex-col gap-2" aria-label="Fotos do produto" data-testid="pantry-item-gallery">
            <p className="text-xs font-medium text-muted-foreground">Fotos do produto ({item.fotos.length})</p>
            <ul className="flex gap-3 overflow-x-auto pb-1">
                {item.fotos.map((foto, index) => {
                    const name = `Foto ${index + 1} de ${item.nome}`
                    return (
                        <li key={foto.id} className="flex w-20 shrink-0 flex-col gap-1" data-cover={foto.capa || undefined}>
                            <div className={cn("relative h-20 w-20 overflow-hidden rounded-md border bg-muted motion-safe:transition-colors motion-safe:duration-200", foto.capa && "border-primary")}>
                                <GalleryPhoto itemId={item.id} fotoId={foto.id} name={name} />
                                <AnimatePresence initial={false}>
                                    {foto.capa && (
                                        <motion.span key="capa" className="absolute inset-x-0 bottom-0 bg-background/80 text-center text-xs" variants={popIn} initial="hidden" animate="visible" exit="exit">
                                            Capa
                                        </motion.span>
                                    )}
                                </AnimatePresence>
                            </div>
                            {!foto.capa && (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-auto min-h-11 whitespace-normal px-1 text-xs leading-tight md:min-h-8"
                                    disabled={setCover.isPending}
                                    aria-label={`Usar ${name} como capa`}
                                    onClick={() =>
                                        setCover.mutate(
                                            { id: item.id, fotoId: foto.id },
                                            {
                                                onError: (error) => {
                                                    toast.error(apiErrorMessage(error, "Não foi possível trocar a capa."))
                                                    if (itemGone(error)) onItemGone()
                                                },
                                            },
                                        )
                                    }
                                >
                                    <Star className="mr-1 h-3 w-3" aria-hidden />
                                    Usar como capa
                                </Button>
                            )}
                        </li>
                    )
                })}
            </ul>
        </section>
    )
}
