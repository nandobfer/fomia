/** Página de apresentação e integração "Landing Page" (módulo `@nandobfer/integracoes/landing`). Módulo PURO. */

/** Seções que podem ser reordenadas e escondidas. Topo e início ficam sempre no alto; o rodapé, sempre no fim. */
export const LANDING_SECTION_IDS = ["recursos", "como-funciona", "convite"] as const
export type LandingSectionId = (typeof LANDING_SECTION_IDS)[number]

export const LANDING_SECTION_LABELS: Record<LandingSectionId, string> = {
    recursos: "Recursos",
    "como-funciona": "Como funciona",
    convite: "Convite final",
}

/** Ícones que um recurso pode usar (lista fixa). Só acréscimos: o conteúdo já publicado continua válido. */
export const LANDING_FEATURE_ICONS = [
    "message",
    "kanban",
    "megaphone",
    "bot",
    "calendar",
    "chart",
    "search",
    "filter",
    "users",
    "sparkles",
    "settings",
    "building",
    "trending",
    "handshake",
    "globe",
    "checklist",
    "clock",
    "shield",
] as const
export type LandingFeatureIcon = (typeof LANDING_FEATURE_ICONS)[number]

export const LANDING_FEATURE_ICON_LABELS: Record<LandingFeatureIcon, string> = {
    message: "Conversa",
    kanban: "Quadro",
    megaphone: "Campanha",
    bot: "Assistente",
    calendar: "Agenda",
    chart: "Gráfico",
    search: "Busca",
    filter: "Filtro",
    users: "Pessoas",
    sparkles: "Inteligência artificial",
    settings: "Configuração",
    building: "Empresa",
    trending: "Crescimento",
    handshake: "Negócio fechado",
    globe: "Internet",
    checklist: "Etapas",
    clock: "Tempo",
    shield: "Segurança",
}

/** Limites das listas e dos textos. */
export const LANDING_LIMITS = {
    features: { min: 1, max: 9 },
    steps: { min: 1, max: 6 },
    highlights: { min: 0, max: 5 },
    seoTitle: 70,
    seoDescription: 160,
    label: 40,
    title: 120,
    text: 400,
    notes: 500,
} as const
