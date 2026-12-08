import { APP_NAME } from "@/lib/app"
import { withBasePath } from "@/lib/base-path"
import type { ThemeLogos } from "@/lib/theme/assets"
import { cn } from "@/lib/utils"

/**
 * Logo do Tema no modo da pessoa: o do Escuro com `data-theme="dark"` e o do Claro nos demais. Sem logo para fundo
 * claro (enviou só o principal), o principal aparece escurecido no Claro.
 */
export function ThemeLogo({ logos, className, alt = APP_NAME }: { logos: ThemeLogos; className?: string; alt?: string }) {
    return (
        <>
            {/* eslint-disable-next-line @next/next/no-img-element -- logo do Tema (arquivo enviado ou padrão de fábrica). */}
            <img src={withBasePath(logos.dark)} alt={alt} className={cn("hidden w-auto dark:block", className)} />
            {/* eslint-disable-next-line @next/next/no-img-element -- idem, versão para fundo claro. */}
            <img src={withBasePath(logos.light ?? logos.dark)} alt={alt} className={cn("w-auto dark:hidden", !logos.light && "brightness-[0.2] contrast-125", className)} />
        </>
    )
}
