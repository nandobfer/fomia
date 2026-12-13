"use client"

import { useState } from "react"
import { ArrowLeft, History, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { ErrorState } from "@/components/feedback/ErrorState"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { tabSwap } from "@/components/motion/presets"
import { Button } from "@/components/ui/button"
import { ResponsivePanel } from "@/components/ui/responsive-panel"
import { Skeleton } from "@/components/ui/skeleton"
import { apiErrorMessage } from "@/lib/api"
import { cn } from "@/lib/utils"
import { formatRecipeDate } from "../format"
import { useRecipeVersion, useRestoreVersion } from "../hooks/useRecipes"
import type { RecipeDetailDto, RecipeVersionSummaryDto } from "../types"
import { RecipeContentView } from "./RecipeContentView"

const ORIGIN_LABELS: Record<RecipeVersionSummaryDto["origem"], string> = { gerada: "Criada pelo chef", ajuste: "Ajuste", restaurada: "Restaurada" }

export function versionCaption(version: RecipeVersionSummaryDto): string {
    if (version.origem === "restaurada") return `Restaurada da versão ${version.restauradaDe}`
    if (version.origem === "ajuste") return version.pedidoAjuste ? `Ajuste: "${version.pedidoAjuste}"` : "Ajuste"
    return ORIGIN_LABELS.gerada
}

interface VersionsPanelProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    recipe: RecipeDetailDto
    /** Ajuste em andamento: restaurar espera. */
    adjusting: boolean
    returnFocus: () => HTMLElement | null
}

/**
 * Versões da receita, da mais nova para a mais antiga. Uma versão anterior abre só para leitura, com "Restaurar esta
 * versão" (que cria uma versão nova com aquele conteúdo; nada é apagado).
 */
export function VersionsPanel({ open, onOpenChange, recipe, adjusting, returnFocus }: VersionsPanelProps) {
    const [viewing, setViewing] = useState<number | null>(null)
    const version = useRecipeVersion(recipe.id, viewing)
    const restore = useRestoreVersion(recipe.id)
    const close = (next: boolean) => {
        onOpenChange(next)
        if (!next) setViewing(null)
    }
    const doRestore = (numero: number) =>
        restore.mutate(
            { numero, versaoAtual: recipe.versaoAtual },
            {
                onSuccess: () => {
                    toast.success(`Versão ${numero} restaurada.`)
                    close(false)
                },
                onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível restaurar a versão.")),
            },
        )

    return (
        <ResponsivePanel
            open={open}
            onOpenChange={close}
            mobile="fullscreen"
            className="md:max-w-3xl"
            title={viewing === null ? "Versões anteriores" : `Versão ${viewing}`}
            description={viewing === null ? "Toque numa versão para ver. Restaurar cria uma versão nova." : "Somente leitura."}
            returnFocus={returnFocus}
            footer={
                viewing !== null ? (
                    <>
                        <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => setViewing(null)}>
                            <ArrowLeft aria-hidden />
                            Voltar às versões
                        </Button>
                        {viewing !== recipe.versaoAtual && (
                            <Button type="button" className="h-11 md:h-9" disabled={restore.isPending || adjusting} onClick={() => doRestore(viewing)}>
                                {restore.isPending ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <History aria-hidden />}
                                Restaurar esta versão
                            </Button>
                        )}
                    </>
                ) : undefined
            }
        >
            <PresenceSwap swapKey={viewing === null ? "lista" : `versao-${viewing}-${version.isPending ? "c" : version.isError ? "e" : "ok"}`} variants={tabSwap}>
                {viewing === null ? (
                    <ul className="flex flex-col gap-2">
                        {recipe.versoes.map((row) => (
                            <li key={row.numero}>
                                <button type="button" className={cn("flex min-h-14 w-full flex-col gap-1 rounded-xl border bg-card px-4 py-3 text-left hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", row.numero === recipe.versaoAtual && "border-primary/60")} onClick={() => setViewing(row.numero)}>
                                    <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                                        <span>
                                            Versão {row.numero} · {row.titulo}
                                        </span>
                                        {row.numero === recipe.versaoAtual && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] text-primary-foreground">Atual</span>}
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        {formatRecipeDate(row.criadaEm)} · {versionCaption(row)}
                                    </span>
                                    {row.oQueMudou && row.origem === "ajuste" && <span className="text-xs">{row.oQueMudou}</span>}
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : version.isPending ? (
                    <Skeleton className="h-72 w-full" aria-label="Carregando a versão" />
                ) : version.isError ? (
                    <ErrorState title="Não foi possível carregar a versão" onRetry={() => void version.refetch()} />
                ) : (
                    <div className="flex flex-col gap-4">
                        <div>
                            <h3 className="text-lg font-semibold">{version.data.conteudo.titulo}</h3>
                            {version.data.conteudo.descricao && <p className="text-sm text-muted-foreground">{version.data.conteudo.descricao}</p>}
                        </div>
                        <RecipeContentView content={version.data.conteudo} readOnly />
                    </div>
                )}
            </PresenceSwap>
        </ResponsivePanel>
    )
}
