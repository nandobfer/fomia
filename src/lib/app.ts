/**
 * Identidade do app (módulo PURO: servidor e navegador). Ponto ÚNICO dos textos e identificadores que mudam de projeto
 * para projeto: título, descrição, slug (Engramind, `User-Agent`, prefixos) e repositório.
 */

export const APP_NAME = "FomIA"
export const APP_DESCRIPTION = "Receitas geradas por IA a partir da sua despensa"
/** Slug curto, minúsculo e sem espaço (ex.: `fomia`): app no Engramind, identidade nas chamadas externas. */
export const APP_SLUG = "fomia"
export const APP_REPOSITORY_URL = "https://github.com/nandobfer/fomia"

/** Identidade enviada nas chamadas a serviços externos (Exa, Engramind, Perfix, OpenCode Go, Command Code). */
export const APP_USER_AGENT = APP_SLUG
