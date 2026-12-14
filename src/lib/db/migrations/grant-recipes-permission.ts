import { AppMigration } from "@/lib/db/models/AppMigration"
import { Role } from "@/lib/db/models/Role"
import { PANTRY_PERMISSION, RECIPES_PERMISSION } from "@/lib/permissions/catalog"

export const GRANT_RECIPES_PERMISSION_MIGRATION = "grant-recipes-permission"

/**
 * Concede a permissão das receitas a todo perfil que usa a despensa, UMA única vez (registro em `app_migrations`).
 * Depois disso o administrador pode retirá-la sem que a próxima subida a devolva. O coringa `*` já cobre tudo.
 */
export async function grantRecipesPermission(): Promise<void> {
    if (await AppMigration.exists({ nome: GRANT_RECIPES_PERMISSION_MIGRATION })) return
    await Role.updateMany({ permissoes: PANTRY_PERMISSION }, { $addToSet: { permissoes: RECIPES_PERMISSION } })
    await AppMigration.updateOne({ nome: GRANT_RECIPES_PERMISSION_MIGRATION }, { $setOnInsert: { nome: GRANT_RECIPES_PERMISSION_MIGRATION, executadaEm: new Date() } }, { upsert: true })
}
