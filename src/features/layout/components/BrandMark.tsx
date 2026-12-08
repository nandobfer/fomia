import { cn } from "@/lib/utils"
import { withBasePath } from "@/lib/base-path"

/** Marca do app (menu lateral e cabeçalho do celular): imagem decorativa, o nome fica no link. */
export function BrandMark({ src, className }: { src: string; className?: string }) {
    return (
        // eslint-disable-next-line @next/next/no-img-element -- marca pequena (arquivo do Tema ou o padrão de fábrica); o caminho passa por `withBasePath`.
        <img src={withBasePath(src)} alt="" className={cn("h-9 w-9 shrink-0 rounded-md drop-shadow-[0_0_12px_color-mix(in_oklab,var(--primary)_45%,transparent)]", className)} />
    )
}
