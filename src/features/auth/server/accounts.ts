import { Types } from "mongoose"
import { DomainError } from "@/lib/api/route"
import { recordAudit } from "@/lib/audit/record"
import { hashPassword, rejectWithEqualTiming, verifyPassword } from "@/lib/auth/password"
import { dbConnect } from "@/lib/db"
import { Role } from "@/lib/db/models/Role"
import { User, type IUser } from "@/lib/db/models/User"
import { ADMIN_ROLE_SLUG } from "@/lib/permissions/catalog"
import { loggerFor } from "@/lib/logger"
import { signInSchema, type SignUpInput } from "../schemas"
import { currentLegalVersion } from "@/features/legal/server/current"
import { defaultSignupRoleId } from "./signup-settings"

/**
 * Contas de acesso: login por senha (`authorize` do Credentials), primeiro login com Google e autocadastro.
 *
 * Regras:
 * - a PRIMEIRA conta do app vira administradora (perfil `administrador`, coringa `*`), com o cadastro aberto mesmo sem
 *   perfil padrão nem termos publicados;
 * - depois dela, o cadastro (senha ou Google) exige o perfil padrão válido (Integrações › Perfix) e os termos
 *   publicados (Integrações › Termos); o autocadastro por senha registra o aceite da versão vigente;
 * - a senha é conferida ANTES de olhar se a conta está ativa, e e-mail desconhecido gasta o mesmo tempo de um
 *   conhecido (`rejectWithEqualTiming`): a tela nunca revela se um e-mail existe.
 */

export const SIGNUP_UNAVAILABLE_CODE = "SIGNUP_UNAVAILABLE"
export const SIGNUP_UNAVAILABLE_MESSAGE = "Cadastro indisponível no momento. Peça a um administrador para abrir os cadastros em Integrações › Perfix."
const EMAIL_TAKEN_MESSAGE = "Já existe uma conta com este e-mail. Entre com ela ou recupere o acesso com o administrador."
const TERMS_OUTDATED_MESSAGE = "Os termos foram atualizados. Recarregue a página e aceite a versão vigente."

const log = () => loggerFor({ module: "auth" })

export interface SessionUser {
    id: string
    email: string
    name: string
}

const toSessionUser = (user: Pick<IUser, "_id" | "email" | "nome">): SessionUser => ({ id: String(user._id), email: user.email, name: user.nome })

/** Metadados de um erro para o log (nunca a mensagem do E11000, que carrega o e-mail). */
export function errorMetadata(error: unknown): { name?: string; code?: unknown } {
    return { name: error instanceof Error ? error.name : undefined, code: (error as { code?: unknown } | null)?.code }
}

export type CredentialsOutcome = { status: "ok"; user: SessionUser } | { status: "invalid" } | { status: "inactive" }

export async function authorizeCredentials(raw: unknown): Promise<CredentialsOutcome> {
    const parsed = signInSchema.safeParse(raw)
    if (!parsed.success) return { status: "invalid" }
    const { email, senha } = parsed.data

    await dbConnect()
    const user = await User.findOne({ email }).select("+senhaHash").lean<IUser>()
    if (!user?.senhaHash) {
        await rejectWithEqualTiming(senha)
        return { status: "invalid" }
    }
    if (!(await verifyPassword(senha, user.senhaHash))) return { status: "invalid" }
    if (user.ativo === false) return { status: "inactive" }

    await User.updateOne({ _id: user._id }, { $set: { ultimoAcesso: new Date() } })
    return { status: "ok", user: toSessionUser(user) }
}

/** Perfis da conta nova: o administrador para a primeira conta; senão o perfil padrão (ou cadastro fechado). */
async function rolesForNewAccount(): Promise<{ roleIds: Types.ObjectId[]; first: boolean }> {
    if (!(await User.exists({}))) {
        const admin = await Role.findOne({ slug: ADMIN_ROLE_SLUG }).select("_id").lean()
        if (!admin) throw new DomainError(503, "Perfil administrador ausente: reinicie o app para rodar as migrações.", SIGNUP_UNAVAILABLE_CODE)
        return { roleIds: [admin._id], first: true }
    }
    const [roleId, terms] = await Promise.all([defaultSignupRoleId(), currentLegalVersion({ fresh: true })])
    if (!roleId || !terms) throw new DomainError(409, SIGNUP_UNAVAILABLE_MESSAGE, SIGNUP_UNAVAILABLE_CODE)
    return { roleIds: [new Types.ObjectId(roleId)], first: false }
}

/** Autocadastro por e-mail e senha (`POST /api/auth/sign-up`). */
export async function registerAccount(input: SignUpInput): Promise<SessionUser> {
    await dbConnect()
    const email = input.email.trim().toLowerCase()
    if (await User.exists({ email })) throw new DomainError(409, EMAIL_TAKEN_MESSAGE, "EMAIL_TAKEN")
    const { roleIds, first } = await rolesForNewAccount()
    const vigente = await currentLegalVersion({ fresh: true })
    if (vigente && input.versaoTermos !== vigente) throw new DomainError(409, TERMS_OUTDATED_MESSAGE, "LEGAL_VERSION_OUTDATED")
    try {
        const now = new Date()
        const user = await User.create({
            nome: input.nome.trim(),
            email,
            senhaHash: await hashPassword(input.senha),
            roleIds,
            aceiteTermos: vigente && input.aceiteTermos ? { versao: vigente, aceitoEm: now } : null,
        })
        await recordAudit({ userId: String(user._id), entidade: "Usuario", entidadeId: String(user._id), acao: "CRIAR", depois: { nome: user.nome, email, origem: "cadastro", administrador: first } })
        log().info({ userId: String(user._id), first }, "[auth] conta criada pelo cadastro")
        return toSessionUser(user)
    } catch (error) {
        if ((error as { code?: unknown }).code === 11000) throw new DomainError(409, EMAIL_TAKEN_MESSAGE, "EMAIL_TAKEN")
        throw error
    }
}

export type GoogleAccountOutcome =
    | { status: "ok"; user: SessionUser }
    | { status: "inactive" }
    | { status: "linked-elsewhere" }
    | { status: "no-email" }

/** Primeiro login com Google: liga a conta do mesmo e-mail ou cria uma (mesmas regras do cadastro). */
export async function findOrCreateGoogleAccount(input: { sub: string; email?: string | null; name?: string | null }): Promise<GoogleAccountOutcome> {
    await dbConnect()
    const email = input.email?.trim().toLowerCase()
    const bySub = await User.findOne({ googleSub: input.sub }).lean<IUser>()
    if (bySub) {
        if (bySub.ativo === false) return { status: "inactive" }
        await User.updateOne({ _id: bySub._id }, { $set: { ultimoAcesso: new Date() } })
        return { status: "ok", user: toSessionUser(bySub) }
    }
    if (!email) return { status: "no-email" }
    const byEmail = await User.findOne({ email }).lean<IUser>()
    if (byEmail) {
        if (byEmail.googleSub && byEmail.googleSub !== input.sub) return { status: "linked-elsewhere" }
        if (byEmail.ativo === false) return { status: "inactive" }
        await User.updateOne({ _id: byEmail._id }, { $set: { googleSub: input.sub, ultimoAcesso: new Date() } })
        await recordAudit({ userId: String(byEmail._id), entidade: "Usuario", entidadeId: String(byEmail._id), acao: "ATUALIZAR", depois: { google: "vinculado" } })
        return { status: "ok", user: toSessionUser(byEmail) }
    }
    const { roleIds, first } = await rolesForNewAccount()
    const user = await User.create({ nome: input.name?.trim() || email, email, googleSub: input.sub, roleIds, ultimoAcesso: new Date() })
    await recordAudit({ userId: String(user._id), entidade: "Usuario", entidadeId: String(user._id), acao: "CRIAR", depois: { nome: user.nome, email, origem: "google", administrador: first } })
    return { status: "ok", user: toSessionUser(user) }
}

/** O cadastro está aberto? (primeira conta sempre; depois, perfil padrão válido e termos publicados). */
export async function signupStatus(): Promise<{ open: boolean; first: boolean; termsVersion: number | null }> {
    await dbConnect()
    const first = !(await User.exists({}))
    const termsVersion = await currentLegalVersion({ fresh: true })
    if (first) return { open: true, first, termsVersion }
    return { open: Boolean((await defaultSignupRoleId()) && termsVersion), first, termsVersion }
}
