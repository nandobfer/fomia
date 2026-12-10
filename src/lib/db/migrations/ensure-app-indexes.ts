import { LandingVersion } from "@/lib/db/models/LandingVersion"
import { AppMigration } from "@/lib/db/models/AppMigration"
import { LegalVersion } from "@/lib/db/models/LegalVersion"
import { PantryItem } from "@/lib/db/models/PantryItem"
import { PantryStorageTrash } from "@/lib/db/models/PantryStorageTrash"
import { PendingAudit } from "@/lib/db/models/PendingAudit"
import { PantrySubmission } from "@/lib/db/models/PantrySubmission"
import { Role } from "@/lib/db/models/Role"
import { User } from "@/lib/db/models/User"
import { EngramindWebhookEvent, PendingWrite } from "@/features/engramind/server/models"

/** Cria os índices declarados nos schemas (o `autoIndex` não garante a ordem com o primeiro uso). */
export async function ensureAppIndexes(): Promise<void> {
    await Promise.all([User.createIndexes(), Role.createIndexes(), LegalVersion.createIndexes(), LandingVersion.createIndexes(), PendingWrite.createIndexes(), EngramindWebhookEvent.createIndexes(), AppMigration.createIndexes(), PantryItem.createIndexes(), PantrySubmission.createIndexes(), PantryStorageTrash.createIndexes(), PendingAudit.createIndexes()])
}
