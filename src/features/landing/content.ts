import { APP_NAME } from "@/lib/app"
import type { LandingContent } from "./schemas"

/**
 * Conteúdo de FÁBRICA da página de apresentação (`/`). Os textos vigentes vêm da integração "Landing Page" (versões
 * publicadas em `landing_versions`); este conteúdo vale enquanto nada foi publicado, quando a leitura falha e como
 * ponto de partida do primeiro rascunho. Reescreva-o para o produto ao criar o projeto.
 */
export const DEFAULT_LANDING_CONTENT: LandingContent = {
    seo: {
        titulo: `${APP_NAME}: receitas com o que você tem na despensa`,
        descricao: `O ${APP_NAME} cria receitas sob medida com inteligência artificial a partir dos ingredientes da sua despensa.`,
    },
    botoes: { comecar: "Começar agora", entrar: "Entrar", acessar: "Acessar o app" },
    inicio: {
        chamada: "Sua cozinha com inteligência artificial",
        titulo: "Descubra o que cozinhar",
        destaque: "com o que você já tem.",
        subtitulo: `Cadastre a sua despensa e deixe o ${APP_NAME} montar a receita ideal, com a lista de ingredientes e o passo a passo.`,
        destaques: [
            { id: "destaque-1", texto: "Receitas para quantas pessoas você quiser" },
            { id: "destaque-2", texto: "Vegetariano, sem glúten, saudável e mais" },
            { id: "destaque-3", texto: "Menos desperdício na sua cozinha" },
        ],
    },
    recursos: {
        rotuloMenu: "Recursos",
        chamada: "Recursos",
        titulo: "Da despensa ao prato",
        descricao: "Menos dúvida na hora de cozinhar e menos comida esquecida no armário.",
        itens: [
            { id: "recurso-1", icone: "checklist", titulo: "Despensa organizada", texto: "Cadastre os itens por formulário, pela foto da embalagem ou pela foto da nota fiscal." },
            { id: "recurso-2", icone: "sparkles", titulo: "Receitas com IA", texto: "Um assistente cria receitas sob medida para as suas preferências e restrições." },
            { id: "recurso-3", icone: "filter", titulo: "Do seu jeito", texto: "Escolha usar só o que tem em casa ou liberar a compra de novos ingredientes." },
        ],
    },
    passos: {
        rotuloMenu: "Como funciona",
        chamada: "Como funciona",
        titulo: "Comece em três passos",
        itens: [
            { id: "passo-1", titulo: "Cadastre a despensa", texto: "Adicione os ingredientes que você tem, digitando ou por foto." },
            { id: "passo-2", titulo: "Conte o que quer", texto: "Diga para quantas pessoas, marque as restrições e ajuste o quanto pode comprar." },
            { id: "passo-3", titulo: "Cozinhe", texto: "Receba a lista de ingredientes e o passo a passo da receita." },
        ],
    },
    convite: {
        titulo: "Bora cozinhar?",
        texto: `Crie sua conta e deixe o ${APP_NAME} sugerir o próximo prato.`,
    },
    rodape: { frase: `${APP_NAME}: receitas com o que você tem na despensa.` },
    secoes: [
        { id: "recursos", visivel: true },
        { id: "como-funciona", visivel: true },
        { id: "convite", visivel: true },
    ],
    particulas: { redeNoInicio: true },
}

/** Textos fixos (rótulos de regra, fora da integração). */
export const LANDING_FIXED_TEXT = {
    terms: "Termos de uso",
    privacy: "Política de privacidade",
}
