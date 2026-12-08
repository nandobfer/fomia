import type { Metadata } from "next"
import { PublicLegalPage } from "@/features/legal/components/PublicLegalPage"
import { getCurrentLegal } from "@/features/legal/server/service"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Política de privacidade" }

/** Política de privacidade (página pública): a versão vigente publicada em Integrações › Termos. */
export default async function PrivacidadePage() {
    return <PublicLegalPage title="Política de privacidade" legal={await getCurrentLegal()} pick="politicaPrivacidade" />
}
