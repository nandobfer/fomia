import type { Metadata } from "next"
import { requirePagePermission } from "@/lib/auth/page"
import { ReceitasScreen } from "@/features/receitas/components/ReceitasScreen"

export const metadata: Metadata = { title: "Receitas" }

/** Receitas (`recipes.use`; a API confere de novo e filtra pela dona). */
export default async function Page() {
    const auth = await requirePagePermission("recipes.use")
    return <ReceitasScreen userId={auth.userId} />
}
