import type { Metadata } from "next"
import { requirePagePermission } from "@/lib/auth/page"
import { MinhaDespensaScreen } from "@/features/despensa/components/MinhaDespensaScreen"

export const metadata: Metadata = { title: "Minha despensa" }

/** Minha despensa (`pantry.use`; a API confere de novo e filtra pela dona). */
export default async function Page() {
    const auth = await requirePagePermission("pantry.use")
    return <MinhaDespensaScreen userId={auth.userId} />
}
