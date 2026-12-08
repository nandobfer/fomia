import { z } from "zod"

/** Perfil de acesso (criar e editar): o mesmo schema na API e no formulário. */
export const roleInputSchema = z.object({
    nome: z.string().trim().min(2, "Informe ao menos 2 caracteres").max(60, "Máximo de 60 caracteres"),
    descricao: z.string().trim().max(200, "Máximo de 200 caracteres"),
    permissoes: z.array(z.string().min(1)).max(500, "Permissões demais"),
    ativo: z.boolean(),
})
export type RoleInput = z.infer<typeof roleInputSchema>
