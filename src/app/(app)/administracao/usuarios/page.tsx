import type { Metadata } from "next"
import { requirePagePermission } from "@/lib/auth/page"
import { UsersScreen } from "@/features/users/components/UsersScreen"

export const metadata: Metadata = { title: "Usuários" }

/** Administração › Usuários (`users.view`; a API confere de novo). */
export default async function Page() {
    await requirePagePermission("users.view")
    return <UsersScreen />
}
