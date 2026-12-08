import { CredentialsSignin, type NextAuthConfig } from "next-auth"
import Credentials from "next-auth/providers/credentials"
import Google from "next-auth/providers/google"
import { Types } from "mongoose"
import { DomainError } from "@/lib/api/route"
import { SIGN_IN_PATH } from "@/lib/auth/paths"
import { dbConnect } from "@/lib/db"
import { User, type IUser } from "@/lib/db/models/User"
import { logger } from "@/lib/logger"
import { INACTIVE_USER_CODE, SIGN_IN_ERROR_CODES } from "../sign-in-errors"
import { authorizeCredentials, errorMetadata, findOrCreateGoogleAccount, SIGNUP_UNAVAILABLE_CODE } from "./accounts"
import type { AuthIntegrationSettings } from "./settings"

/**
 * Configuração do Auth.js v5, montada a cada requisição pelo `src/auth.ts` com a integração "Autenticação": métodos de
 * entrada liga/desliga, o Google só entra ligado e com Client ID + Client secret (sempre pedindo a conta), e a duração
 * da sessão vem da integração. Sessão JWT, sem adapter: a conta é o documento de `users` e `session.user.id` é o `_id`.
 * "Sair" encerra todas as sessões da conta (`sessionVersion`).
 */

/** Conta desativada que acertou a senha: a tela mostra "Usuário sem acesso…". */
export class InactiveUserSignin extends CredentialsSignin {
    override code = INACTIVE_USER_CODE
}

const signInRedirect = (code: string) => `${SIGN_IN_PATH}?error=${code}`

async function sessionVersionOf(userId: string): Promise<number | null> {
    await dbConnect()
    const user = await User.findById(userId).select({ sessionVersion: 1 }).lean<IUser>()
    return user ? (user.sessionVersion ?? 0) : null
}

export function buildAuthConfig(settings: AuthIntegrationSettings): NextAuthConfig {
    const providers: NextAuthConfig["providers"] = [
        Credentials({
            id: "credentials",
            name: "E-mail e senha",
            credentials: { email: { label: "E-mail", type: "email" }, senha: { label: "Senha", type: "password" } },
            async authorize(credentials) {
                // Método desligado na integração: a tela esconde o formulário e o servidor recusa.
                if (!settings.emailPassword) return null
                const outcome = await authorizeCredentials(credentials)
                if (outcome.status === "inactive") throw new InactiveUserSignin()
                return outcome.status === "ok" ? outcome.user : null
            },
        }),
    ]
    // `select_account`: o Google sempre pergunta a conta.
    if (settings.google) providers.push(Google({ clientId: settings.google.clientId, clientSecret: settings.google.clientSecret, authorization: { params: { prompt: "select_account" } } }))

    return {
        secret: process.env.AUTH_SECRET,
        trustHost: true,
        session: { strategy: "jwt", maxAge: settings.session.maxAge, updateAge: settings.session.updateAge },
        pages: { signIn: SIGN_IN_PATH, error: SIGN_IN_PATH },
        providers,
        callbacks: {
            async signIn({ account, profile, user }) {
                if (account?.provider !== "google") return true
                // Só e-mail confirmado pelo Google liga (ou cria) a conta com aquele e-mail.
                if ((profile as { email_verified?: unknown } | undefined)?.email_verified !== true) {
                    logger.warn({ provider: "google", code: "EMAIL_UNVERIFIED" }, "Login com Google recusado: e-mail não verificado")
                    return signInRedirect(SIGN_IN_ERROR_CODES.googleFailed)
                }
                try {
                    const outcome = await findOrCreateGoogleAccount({ sub: account.providerAccountId, email: profile?.email ?? user.email, name: profile?.name ?? user.name })
                    if (outcome.status === "inactive") return signInRedirect(SIGN_IN_ERROR_CODES.userInactive)
                    if (outcome.status === "linked-elsewhere") return signInRedirect(SIGN_IN_ERROR_CODES.googleLinkedElsewhere)
                    if (outcome.status === "no-email") return signInRedirect(SIGN_IN_ERROR_CODES.googleFailed)
                    user.id = outcome.user.id
                    user.email = outcome.user.email
                    user.name = outcome.user.name
                    return true
                } catch (error) {
                    if (error instanceof DomainError && error.code === SIGNUP_UNAVAILABLE_CODE) {
                        logger.warn({ code: SIGNUP_UNAVAILABLE_CODE, provider: "google" }, "Primeiro login Google bloqueado: cadastro fechado")
                        return signInRedirect(SIGN_IN_ERROR_CODES.signupUnavailable)
                    }
                    // Só metadados: o E11000 carrega o valor duplicado (o e-mail).
                    logger.error({ provider: "google", ...errorMetadata(error) }, "Falha no login com Google")
                    return signInRedirect(SIGN_IN_ERROR_CODES.googleFailed)
                }
            },
            async jwt({ token, user }) {
                if (user?.id && Types.ObjectId.isValid(user.id)) {
                    token.id = user.id
                    token.sv = (await sessionVersionOf(user.id)) ?? 0
                    return token
                }
                // Cada leitura da sessão confere a versão: "Sair" em outro lugar a encerrou.
                if (typeof token.id === "string") {
                    const current = await sessionVersionOf(token.id)
                    if (current === null || current !== (typeof token.sv === "number" ? token.sv : 0)) return null
                }
                return token
            },
            async session({ session, token }) {
                if (session.user && typeof token.id === "string") session.user.id = token.id
                return session
            },
        },
        events: {
            // "Sair" encerra TODAS as sessões abertas da conta: a versão sobe e os JWTs antigos deixam de valer.
            async signOut(message) {
                const token = "token" in message ? message.token : null
                if (typeof token?.id !== "string" || !Types.ObjectId.isValid(token.id)) return
                try {
                    await dbConnect()
                    await User.updateOne({ _id: token.id, sessionVersion: typeof token.sv === "number" ? token.sv : 0 }, { $inc: { sessionVersion: 1 } })
                    logger.info({ action: "auth.logout", userId: token.id }, "Sessões da conta encerradas")
                } catch (error) {
                    logger.error({ err: error, action: "auth.logout" }, "Falha ao encerrar as sessões da conta")
                }
            },
        },
    }
}
