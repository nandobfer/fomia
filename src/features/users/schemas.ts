import { z } from "zod"

/** Edição de uma conta (Administração › Usuários): o mesmo schema na API e no formulário. */
export const userUpdateSchema = z.object({
    nome: z.string().trim().min(2, "Informe ao menos 2 caracteres").max(100, "Máximo de 100 caracteres"),
    roleIds: z.array(z.string().regex(/^[a-f0-9]{24}$/i, "Perfil inválido")).max(50, "Perfis demais"),
    ativo: z.boolean(),
})
export type UserUpdateInput = z.infer<typeof userUpdateSchema>
