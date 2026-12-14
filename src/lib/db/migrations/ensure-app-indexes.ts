import { LandingVersion } from "@/lib/db/models/LandingVersion"
import { AppMigration } from "@/lib/db/models/AppMigration"
import { AuditLog } from "@/lib/db/models/AuditLog"
import { LegalVersion } from "@/lib/db/models/LegalVersion"
import { PantryItem } from "@/lib/db/models/PantryItem"
import { PantrySaveReceipt } from "@/lib/db/models/PantrySaveReceipt"
import { PantryStorageTrash } from "@/lib/db/models/PantryStorageTrash"
import { PendingAudit } from "@/lib/db/models/PendingAudit"
import { PantrySubmission } from "@/lib/db/models/PantrySubmission"
import { Recipe } from "@/lib/db/models/Recipe"
import { RecipeGeneration } from "@/lib/db/models/RecipeGeneration"
import { RecipePreference } from "@/lib/db/models/RecipePreference"
import { Role } from "@/lib/db/models/Role"
import { User } from "@/lib/db/models/User"
import { EngramindWebhookEvent, PendingWrite } from "@/features/engramind/server/models"

/** Cria os índices declarados nos schemas (o `autoIndex` não garante a ordem com o primeiro uso). */
export async function ensureAppIndexes(): Promise<void> {
    await Promise.all([User.createIndexes(), Role.createIndexes(), LegalVersion.createIndexes(), LandingVersion.createIndexes(), PendingWrite.createIndexes(), EngramindWebhookEvent.createIndexes(), AppMigration.createIndexes(), PantryItem.createIndexes(), PantrySubmission.createIndexes(), PantryStorageTrash.createIndexes(), PantrySaveReceipt.createIndexes(), Recipe.createIndexes(), RecipeGeneration.createIndexes(), RecipePreference.createIndexes(), PendingAudit.createIndexes(), auditLogIndexes()])
}

/**
 * `audit_logs` é capped: `init()` cria a coleção com essas opções antes dos índices (um `createIndex` numa coleção que
 * ainda não existe a criaria sem o limite). Inclui o índice da listagem (`timestamp` + `_id`).
 */
const auditLogIndexes = () => AuditLog.init().then(() => AuditLog.createIndexes())
