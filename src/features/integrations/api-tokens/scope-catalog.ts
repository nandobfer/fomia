import { PUBLIC_TOKEN_ROUTES } from "@/features/public-api/routes"
import type { ApiTokenScopeCatalogDto } from "./types"

/** Catálogo de escopos que um token pode receber (SOMENTE servidor): as rotas públicas por token. */
export async function apiTokenScopeCatalog(): Promise<ApiTokenScopeCatalogDto> {
    return { routes: PUBLIC_TOKEN_ROUTES.map((route) => ({ method: route.method, path: route.path, scope: route.scope, summary: route.summary })) }
}
