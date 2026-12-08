import { LandingVersion } from "@/lib/db/models/LandingVersion"
import { LegalVersion } from "@/lib/db/models/LegalVersion"
import { Role } from "@/lib/db/models/Role"
import { User } from "@/lib/db/models/User"
import { EngramindWebhookEvent, PendingWrite } from "@/features/engramind/server/models"

/** Cria os índices declarados nos schemas (o `autoIndex` não garante a ordem com o primeiro uso). */
export async function ensureAppIndexes(): Promise<void> {
    await Promise.all([User.createIndexes(), Role.createIndexes(), LegalVersion.createIndexes(), LandingVersion.createIndexes(), PendingWrite.createIndexes(), EngramindWebhookEvent.createIndexes()])
}
