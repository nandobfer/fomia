import type { Metadata } from "next"
import { requirePageAuth } from "@/lib/auth/page"
import { HomeScreen } from "@/features/home/components/HomeScreen"

export const metadata: Metadata = { title: "Início" }

/** Início da área logada. */
export default async function InicioPage() {
    const auth = await requirePageAuth()
    return <HomeScreen userName={auth.user.nome} />
}
