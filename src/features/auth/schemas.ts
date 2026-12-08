import { z } from "zod"

/** Schemas da entrada (login) e do autocadastro (API e formulários). */

export const PASSWORD_MIN_LENGTH = 8
export const SIGN_IN_EMPTY_MESSAGE = "Informe o e-mail e a senha."
export const PASSWORD_MISMATCH_MESSAGE = "As senhas não conferem."
export const TERMS_REQUIRED_MESSAGE = "Aceite os termos de uso e a política de privacidade para criar a conta."

export const emailSchema = z.string().trim().toLowerCase().email("E-mail inválido").max(100, "Máximo de 100 caracteres")

export const passwordSchema = z
    .string()
    .min(PASSWORD_MIN_LENGTH, `A senha precisa ter no mínimo ${PASSWORD_MIN_LENGTH} caracteres`)
    .max(200, "Senha longa demais")

/** Entrada: campos vazios → "Informe o e-mail e a senha."; o resto vira "E-mail ou senha inválidos.". */
export const signInSchema = z.object({
    email: z.string().trim().toLowerCase().min(1, SIGN_IN_EMPTY_MESSAGE),
    senha: z.string().min(1, SIGN_IN_EMPTY_MESSAGE),
})
export type SignInInput = z.infer<typeof signInSchema>

/**
 * Autocadastro: nome, e-mail, senha e confirmação. Com termos publicados, exige o aceite da versão vigente
 * (`versaoTermos`, conferida no servidor); sem termos publicados só o primeiro acesso (o administrador) se cadastra.
 */
export const signUpSchema = z
    .object({
        nome: z.string().trim().min(2, "Informe ao menos 2 caracteres").max(100, "Máximo de 100 caracteres"),
        email: emailSchema,
        senha: passwordSchema,
        confirmarSenha: z.string(),
        aceiteTermos: z.boolean(),
        versaoTermos: z.number().int().positive().nullable(),
    })
    .refine((value) => value.senha === value.confirmarSenha, { message: PASSWORD_MISMATCH_MESSAGE, path: ["confirmarSenha"] })
    .refine((value) => value.versaoTermos === null || value.aceiteTermos, { message: TERMS_REQUIRED_MESSAGE, path: ["aceiteTermos"] })
export type SignUpInput = z.input<typeof signUpSchema>
