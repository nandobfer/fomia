import type { Metadata } from "next"
import { requirePagePermission } from "@/lib/auth/page"
import { PantryScannerScreen } from "@/features/despensa/components/PantryScannerScreen"

export const metadata: Metadata = { title: "Escaneador" }

/** Escaneador da Minha despensa (`pantry.use`; a API confere de novo e filtra pela dona). Tela cheia, sem a casca. */
export default async function Page() {
    const auth = await requirePagePermission("pantry.use")
    return <PantryScannerScreen userId={auth.userId} />
}
