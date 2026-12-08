/**
 * Lista das migrações do app, na ordem de execução. Importado dinamicamente por `runMigrations()` para evitar ciclos de
 * import com os modelos. Cada migração é idempotente (roda a cada subida do processo).
 */
import { registerMigrations } from "./index"
import { ensureAppIndexes } from "./ensure-app-indexes"
import { seedRoles } from "./seed-roles"

registerMigrations(
    // Índices únicos das coleções do app (e-mail, slug do perfil, versão dos termos...).
    { name: "ensure-app-indexes", run: () => ensureAppIndexes() },
    // Perfis iniciais: Administrador (coringa `*`) e Membro.
    { name: "seed-roles", run: () => seedRoles() },
)
