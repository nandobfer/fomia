import type { Metadata } from "next"
import { requirePagePermission } from "@/lib/auth/page"
import { AuditScreen } from "@/features/audit/components/AuditScreen"

export const metadata: Metadata = { title: "Auditoria" }

/** Administração › Auditoria (`audit.view`; a API confere de novo). */
export default async function Page() {
    await requirePagePermission("audit.view")
    return <AuditScreen />
}
