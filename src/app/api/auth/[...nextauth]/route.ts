import { handlers } from "@/auth"

export const runtime = "nodejs"

/** Rotas do Auth.js (`/api/auth/*`): entrada, saída, sessão e o retorno do Google. */
export const { GET, POST } = handlers
