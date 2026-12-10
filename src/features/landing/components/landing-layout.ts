/** Contêiner das seções da página de apresentação: largura toda, com o respiro lateral da casca do app. */
export const LANDING_CONTAINER = "mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-10"

/**
 * O mesmo contêiner para o que fica preso à borda da tela (topo fixo e menu do celular): o respiro lateral ou o
 * recorte do notch em paisagem (app instalado), o que for maior. No navegador comum o inset vale 0 e nada muda.
 */
export const LANDING_CONTAINER_SAFE =
    "mx-auto w-full max-w-7xl pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] lg:pl-[max(2.5rem,env(safe-area-inset-left))] lg:pr-[max(2.5rem,env(safe-area-inset-right))]"
