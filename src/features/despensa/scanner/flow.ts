import type { PantrySubmissionDto } from "../types"

/**
 * Situação de um código DESCONHECIDO diante do envio aberto (módulo PURO). Há no máximo um envio aberto por pessoa:
 *
 * - `novo`: sem envio, ou rascunho sem produto escaneado — as fotos entram nele;
 * - `retomar`: o envio já é deste produto (em qualquer etapa) — o painel continua de onde parou;
 * - `outro-pendente`: o envio tem OUTRO produto escaneado — o painel oferece continuar esse ou descartar as fotos dele;
 * - `envio-em-andamento`: lendo, em conferência ou com erro sem produto escaneado — aviso e "Ir para a despensa";
 * - `indisponivel`: sem agente configurado e nada a retomar — só produtos cadastrados podem ser adicionados.
 */
export type UnknownScanFlow = "novo" | "retomar" | "outro-pendente" | "envio-em-andamento" | "indisponivel"

export function unknownScanFlow(submission: PantrySubmissionDto | null, codigo: string, disponivel: boolean): UnknownScanFlow {
    const pendente = submission?.escaneado?.codigo ?? null
    if (pendente === codigo) return "retomar"
    if (pendente) return "outro-pendente"
    if (submission && submission.status !== "rascunho") return "envio-em-andamento"
    if (!disponivel) return "indisponivel"
    return "novo"
}

/** Etapa do painel do produto desconhecido, tirada do envio (o painel sobrevive a sair e voltar). */
export type UnknownScanStep = "fotos" | "lendo" | "conferencia" | "erro"

export function unknownScanStep(submission: PantrySubmissionDto | null): UnknownScanStep {
    if (!submission?.escaneado) return "fotos"
    if (submission.status === "processando") return "lendo"
    if (submission.status === "conferencia") return "conferencia"
    if (submission.status === "erro") return "erro"
    return "fotos"
}
