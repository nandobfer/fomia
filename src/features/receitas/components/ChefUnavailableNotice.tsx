"use client"

import Link from "next/link"
import { ChefHat } from "lucide-react"
import { usePermissions } from "@nandobfer/perfix/react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { RECIPE_AGENT_ID, RECIPE_MESSAGES } from "../constants"

/** Agente indisponível: o aviso para todos e, para quem vê Integrações, o atalho para a aba do chef. */
export function ChefUnavailableNotice() {
    const { can } = usePermissions()
    return (
        <Alert variant="warning" role="status">
            <ChefHat className="h-4 w-4" aria-hidden />
            <AlertDescription className="flex flex-col gap-1">
                <span>{RECIPE_MESSAGES.agentUnavailable}</span>
                {can("integrations.view") && (
                    <Link href={`/integracoes/ia?aba=${RECIPE_AGENT_ID}`} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 md:min-h-0">
                        Configurar o Agente Chef
                    </Link>
                )}
            </AlertDescription>
        </Alert>
    )
}
