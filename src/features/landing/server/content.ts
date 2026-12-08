import { getCurrentLandingContent } from "@nandobfer/integracoes/landing/server"
import type { LandingContent } from "../schemas"
import "./module"

/**
 * Conteúdo da página pública: o da versão vigente ou, sem publicação, o de fábrica. NUNCA lança (banco fora do ar =
 * conteúdo de fábrica). Não depende da central de integrações.
 */
export function getPublicLandingContent(): Promise<LandingContent> {
    return getCurrentLandingContent<LandingContent>()
}
