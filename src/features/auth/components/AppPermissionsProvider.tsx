"use client"

import type { ReactNode } from "react"
import type { RoleLike } from "@nandobfer/perfix"
import { PermissionsProvider } from "@nandobfer/perfix/react"

/**
 * Permissões efetivas da conta para o `usePermissions`/`Can` das telas. Fronteira de cliente própria: o
 * `@nandobfer/perfix/react` não declara `"use client"` e não pode ser importado direto num Server Component.
 */
export function AppPermissionsProvider({ permissions, roles, children }: { permissions: readonly string[]; roles: readonly RoleLike[]; children: ReactNode }) {
    return (
        <PermissionsProvider permissions={permissions} roles={roles}>
            {children}
        </PermissionsProvider>
    )
}
