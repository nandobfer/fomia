import type { Metadata } from "next"
import { PublicLegalPage } from "@/features/legal/components/PublicLegalPage"
import { getCurrentLegal } from "@/features/legal/server/service"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Termos de uso" }

/** Termos de uso (página pública): a versão vigente publicada em Integrações › Termos. */
export default async function TermosPage() {
    return <PublicLegalPage title="Termos de uso" legal={await getCurrentLegal()} pick="termosDeUso" />
}
