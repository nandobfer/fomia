import { cn } from "@/lib/utils"

const BAR = "absolute rounded-full bg-white"

/**
 * Mira no centro da prévia: cruz fina com um vão no meio, branca com sombra escura para ler sobre fundo claro e
 * escuro. Não intercepta toques. O centro dela é o ponto de mira (a FOM-8 reconhece o produto ali).
 */
export function CameraReticle({ className }: { className?: string }) {
    return (
        <div aria-hidden data-testid="camera-reticle" className={cn("pointer-events-none absolute left-1/2 top-1/2 h-9 w-9 -translate-x-1/2 -translate-y-1/2 drop-shadow-sm drop-shadow-black/80", className)}>
            <span className={cn(BAR, "left-0 top-1/2 h-[1.5px] w-3 -translate-y-1/2")} />
            <span className={cn(BAR, "right-0 top-1/2 h-[1.5px] w-3 -translate-y-1/2")} />
            <span className={cn(BAR, "left-1/2 top-0 h-3 w-[1.5px] -translate-x-1/2")} />
            <span className={cn(BAR, "bottom-0 left-1/2 h-3 w-[1.5px] -translate-x-1/2")} />
        </div>
    )
}
