"use client"

import { useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { API_SCOPE_ALL, scopesToSelection, selectionToScopes, type ApiTokenScopeSelection } from "../../api-tokens/scopes"
import type { ApiTokenScopeCatalogDto } from "../../api-tokens/types"

interface ApiTokenScopeFormProps {
    catalog: ApiTokenScopeCatalogDto
    /** Escopos iniciais (edição); a seleção da tela vive aqui e cada mudança devolve os escopos. */
    initialScopes: readonly string[]
    onChange: (scopes: string[]) => void
    error?: string
}

/** Escopos do token: rotas da API v1. */
export function ApiTokenScopeForm({ catalog, initialScopes, onChange, error }: ApiTokenScopeFormProps) {
    const [selection, setSelection] = useState<ApiTokenScopeSelection>(() => scopesToSelection(initialScopes))
    const update = (next: ApiTokenScopeSelection) => {
        setSelection(next)
        onChange(selectionToScopes(next))
    }
    const scopedRoutes = catalog.routes.filter((route) => route.scope)
    const freeRoutes = catalog.routes.filter((route) => !route.scope)

    return (
        <div className="space-y-4">
            <section className="space-y-2 rounded-md border p-3">
                <p className="text-sm font-medium">API v1</p>
                <div className="flex items-start gap-2">
                    <Checkbox id="scope-api-all" checked={selection.apiAll} onCheckedChange={(apiAll) => update({ ...selection, apiAll })} />
                    <Label htmlFor="scope-api-all" className="text-sm font-normal">
                        Todas as rotas da API v1 <code className="font-mono text-xs text-muted-foreground">{API_SCOPE_ALL}</code>
                    </Label>
                </div>
                {scopedRoutes.map((route) => (
                    <div key={route.path} className="flex items-start gap-2 pl-6">
                        <Checkbox
                            id={`scope-route-${route.path}`}
                            disabled={selection.apiAll}
                            checked={selection.apiAll || selection.apiRoutes.includes(route.scope as string)}
                            onCheckedChange={(on) => update({ ...selection, apiRoutes: on ? [...selection.apiRoutes, route.scope as string] : selection.apiRoutes.filter((item) => item !== route.scope) })}
                        />
                        <Label htmlFor={`scope-route-${route.path}`} className="text-sm font-normal">
                            {route.method} {route.path} — {route.summary}
                        </Label>
                    </div>
                ))}
                {freeRoutes.map((route) => (
                    <p key={route.path} className="text-xs text-muted-foreground">
                        <code className="font-mono">
                            {route.method} {route.path}
                        </code>{" "}
                        sempre liberado (qualquer token válido).
                    </p>
                ))}
            </section>

            <AnimatePresence initial={false}>
                {error && (
                    <motion.p key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} role="alert" className="text-xs text-destructive">
                        {error}
                    </motion.p>
                )}
            </AnimatePresence>
        </div>
    )
}
