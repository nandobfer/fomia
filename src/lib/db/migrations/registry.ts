/**
 * Lista das migrações do app, na ordem de execução. Importado dinamicamente por `runMigrations()` para evitar ciclos de
 * import com os modelos. Cada migração é idempotente (roda a cada subida do processo).
 */
import { registerMigrations } from "./index"
import { ensureAppIndexes } from "./ensure-app-indexes"
import { grantPantryPermission } from "./grant-pantry-permission"
import { migratePantryPackaging } from "./migrate-pantry-packaging"
import { seedRoles } from "./seed-roles"

registerMigrations(
    // FOM-3: itens da despensa em embalagens × conteúdo e o índice único do código de barras. Antes dos índices: os
    // repetidos com o mesmo código são somados antes de o índice único existir.
    { name: "migrate-pantry-packaging", run: async () => void (await migratePantryPackaging()) },
    // Índices únicos das coleções do app (e-mail, slug do perfil, versão dos termos...).
    { name: "ensure-app-indexes", run: () => ensureAppIndexes() },
    // Perfis iniciais: Administrador (coringa `*`) e Membro.
    { name: "seed-roles", run: () => seedRoles() },
    // Permissão da despensa em todos os perfis existentes, uma única vez (`app_migrations`).
    { name: "grant-pantry-permission", run: () => grantPantryPermission() },
    // Envios da despensa parados em `processando` (o processo caiu no meio da leitura) viram `erro`.
    { name: "reconcile-pantry-submissions", run: async () => void (await (await import("@/features/despensa/server/reconcile")).reconcileStalePantrySubmissions()) },
)
