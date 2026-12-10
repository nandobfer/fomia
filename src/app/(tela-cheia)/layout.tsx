import type { ReactNode } from "react"
import { AppAreaGate } from "@/features/layout/components/AppAreaGate"

/**
 * Telas cheias da área logada (ex.: o escaneador): as mesmas guardas da casca (`AppAreaGate`), sem o menu, o cabeçalho
 * móvel, o padding e a animação de página da casca. Cada tela cuida da própria área segura.
 */
export default function FullScreenLayout({ children }: { children: ReactNode }) {
    return <AppAreaGate>{() => children}</AppAreaGate>
}
