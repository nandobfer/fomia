/**
 * Nomes LÓGICOS dos canais privados do Pusher. Módulo PURO (sem dependências de servidor): pode ser importado por hooks
 * de cliente. A publicação fica em `./channels` (somente servidor) e o nome físico (com o espaço de nomes da instância)
 * é montado no transporte (`./namespace`).
 */

/** Canal do app (dados das telas) — qualquer conta logada com os termos aceitos. */
export const appChannel = () => "private-app"
/** Status e debug de uma integração — quem pode ver as integrações. */
export const integrationChannel = (id: string) => `private-integration-${id}`
/** Canal de uma conta (avisos só dela, ex.: perfil alterado). */
export const userChannel = (userId: string) => `private-user-${userId}`

export const INTEGRATION_CHANNEL_PREFIX = "private-integration-"
export const USER_CHANNEL_PREFIX = "private-user-"
