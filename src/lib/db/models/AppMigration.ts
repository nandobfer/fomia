import mongoose, { Schema, type Model } from "mongoose"

/**
 * Registro das migrações que só podem rodar UMA vez (`app_migrations`), como as concessões de permissão: depois de
 * registrada, a migração não roda de novo, então uma alteração posterior feita por administrador não é desfeita.
 */
export interface IAppMigration {
    nome: string
    executadaEm: Date
    /** Contagens da última execução que mudou algo (migrações de dados). */
    resultado?: Record<string, number>
}

const AppMigrationSchema = new Schema<IAppMigration>(
    {
        nome: { type: String, required: true, unique: true },
        executadaEm: { type: Date, required: true },
        resultado: { type: Schema.Types.Mixed, default: undefined },
    },
    { collection: "app_migrations" },
)

export const AppMigration: Model<IAppMigration> = (mongoose.models.AppMigration as Model<IAppMigration>) ?? mongoose.model<IAppMigration>("AppMigration", AppMigrationSchema)
