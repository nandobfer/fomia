import NextAuth from "next-auth"
import { buildAuthConfig } from "@/features/auth/server/auth-config"
import { getAuthIntegrationSettings } from "@/features/auth/server/settings"

/**
 * Auth.js v5. A configuração é resolvida a cada requisição (inicialização preguiçosa): os métodos de entrada, o Google e
 * a duração da sessão vêm da integração "Autenticação". SOMENTE servidor: o proxy (`src/proxy.ts`) não importa este arquivo (ele lê
 * o JWT com `getToken`).
 */
export const { handlers, auth, signIn, signOut } = NextAuth(async () => buildAuthConfig(await getAuthIntegrationSettings()))
