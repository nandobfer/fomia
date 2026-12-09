import { AppMigration } from "@/lib/db/models/AppMigration"
import { Role } from "@/lib/db/models/Role"
import { PANTRY_PERMISSION, WILDCARD } from "@/lib/permissions/catalog"

export const GRANT_PANTRY_PERMISSION_MIGRATION = "grant-pantry-permission"

/**
 * Concede a permissão da despensa a todos os perfis existentes, UMA única vez (registro em `app_migrations`). Depois
 * disso o administrador pode retirá-la de um perfil sem que a próxima subida a devolva. O coringa `*` já cobre tudo.
 */
export async function grantPantryPermission(): Promise<void> {
    if (await AppMigration.exists({ nome: GRANT_PANTRY_PERMISSION_MIGRATION })) return
    await Role.updateMany({ permissoes: { $ne: WILDCARD } }, { $addToSet: { permissoes: PANTRY_PERMISSION } })
    await AppMigration.updateOne({ nome: GRANT_PANTRY_PERMISSION_MIGRATION }, { $setOnInsert: { nome: GRANT_PANTRY_PERMISSION_MIGRATION, executadaEm: new Date() } }, { upsert: true })
}
