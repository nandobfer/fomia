import type { Metadata } from "next"
import { requirePagePermission } from "@/lib/auth/page"
import { RolesScreen } from "@/features/roles/components/RolesScreen"

export const metadata: Metadata = { title: "Perfis de acesso" }

/** Administração › Perfis de acesso (`roles.view`; a API confere de novo). */
export default async function Page() {
    await requirePagePermission("roles.view")
    return <RolesScreen />
}
