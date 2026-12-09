import type { AiProviderId } from "@nandobfer/integracoes/ia"
import { listAiModels } from "@nandobfer/integracoes/modules/integrations/ia/ai/catalog"
import { modelReadsImages } from "../agent/definition"

/**
 * Modelos escolhidos que SABIDAMENTE não leem imagem, pelo catálogo do provedor na central (`listAiModels`, exportado
 * pelo subpath público `./modules/*`; cache curto da própria central). Modalidade desconhecida passa (decisão D1: a tela
 * avisa). Catálogo indisponível: nada é recusado aqui (a disponibilidade do provedor já trata a conexão).
 */
export async function modelsWithoutImageInput(provider: AiProviderId, models: readonly string[]): Promise<string[]> {
    const wanted = [...new Set(models.filter(Boolean))]
    if (!wanted.length) return []
    let catalog: Awaited<ReturnType<typeof listAiModels>>
    try {
        catalog = await listAiModels(provider)
    } catch {
        return []
    }
    return wanted.filter((id) => modelReadsImages(catalog.find((model) => model.id === id)?.inputModalities) === false)
}
