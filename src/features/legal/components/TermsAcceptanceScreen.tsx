"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { AnimatePresence, motion } from "framer-motion"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { LEGAL_VERSION_OUTDATED_CODE } from "@nandobfer/integracoes/termos"
import { formatLegalDateTime } from "@nandobfer/integracoes/termos/react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { ErrorState } from "@/components/feedback/ErrorState"
import { apiErrorCode, apiErrorMessage } from "@/lib/api"
import { LogoutButton } from "@/features/auth/components/LogoutButton"
import { AuthFrame } from "@/features/auth/components/AuthFrame"
import { useAcceptLegal, useMyLegal } from "../hooks/useLegal"
import { LegalTexts } from "./LegalTexts"

/**
 * Aceite obrigatório: no primeiro acesso (cadastro pelo Google) e a cada versão nova publicada, a conta só pode aceitar
 * ou sair. Aceito, o servidor libera as telas e as APIs.
 */
export function TermsAcceptanceScreen() {
    const router = useRouter()
    const query = useMyLegal()
    const accept = useAcceptLegal()
    const [agreed, setAgreed] = useState(false)
    const nothingToAccept = Boolean(query.data) && !query.data!.aceiteNecessario
    // Já aceita (outra aba) ou sem versão publicada: relê a página e o bloqueio some.
    useEffect(() => {
        if (nothingToAccept) router.refresh()
    }, [nothingToAccept, router])

    const vigente = query.data?.vigente ?? null
    const renewal = query.data?.versaoAceita !== null && query.data?.versaoAceita !== undefined

    const submit = () => {
        if (!vigente) return
        accept.mutate(vigente.versao, {
            onSuccess: () => {
                toast.success("Termos aceitos")
                router.refresh()
            },
            onError: (error) => {
                toast.error(apiErrorMessage(error, "Não foi possível registrar o aceite"))
                if (apiErrorCode(error) === LEGAL_VERSION_OUTDATED_CODE) {
                    setAgreed(false)
                    void query.refetch()
                }
            },
        })
    }

    return (
        <AuthFrame wide>
            <AnimatePresence mode="wait" initial={false}>
                {query.isPending ? (
                    <motion.div key="loading" role="status" aria-label="Carregando termos" className="space-y-3">
                        <Skeleton className="h-7 w-2/3" />
                        <Skeleton className="h-96 w-full" />
                    </motion.div>
                ) : query.isError || !vigente ? (
                    <motion.div key="error">
                        <ErrorState title="Não foi possível carregar os termos" description={apiErrorMessage(query.error, "Tente novamente.")} onRetry={() => void query.refetch()} />
                    </motion.div>
                ) : (
                    <motion.section key={`v-${vigente.versao}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} aria-labelledby="terms-acceptance-title" className="flex flex-col gap-4">
                        <header className="space-y-1">
                            <h1 id="terms-acceptance-title" className="text-xl font-semibold">
                                {renewal ? "Os termos foram atualizados" : "Termos de uso e privacidade"}
                            </h1>
                            <p className="text-sm text-muted-foreground">{renewal ? "Uma nova versão foi publicada. Leia e aceite para continuar." : "Para continuar, leia e aceite os termos de uso e a política de privacidade."}</p>
                            <p className="text-xs text-muted-foreground">
                                Versão {vigente.versao}, publicada em {formatLegalDateTime(vigente.publicadoEm)}.
                            </p>
                        </header>
                        <LegalTexts termosDeUso={vigente.termosDeUso} politicaPrivacidade={vigente.politicaPrivacidade} scrollable />
                        <div className="flex items-start gap-2">
                            <Checkbox id="terms-acceptance-agree" checked={agreed} disabled={accept.isPending} onCheckedChange={(checked) => setAgreed(checked === true)} />
                            <Label htmlFor="terms-acceptance-agree" className="text-sm font-normal">
                                Li e aceito os termos de uso e a política de privacidade (versão {vigente.versao}).
                            </Label>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                            <div className="w-24">
                                <LogoutButton />
                            </div>
                            <Button type="button" disabled={!agreed || accept.isPending} onClick={submit}>
                                {accept.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                                Aceitar e continuar
                            </Button>
                        </div>
                    </motion.section>
                )}
            </AnimatePresence>
        </AuthFrame>
    )
}
