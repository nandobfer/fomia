import Link from "next/link"
import { ShieldX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { HOME_HREF } from "@/features/layout/navigation"

/** 403 das páginas (`forbidden()` de `src/lib/auth/page.ts`): a conta não tem a permissão do Perfix. */
export default function Forbidden() {
    return (
        <main className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-4 px-6 py-12 text-center">
            <div className="rounded-full bg-muted p-3">
                <ShieldX className="h-6 w-6 text-muted-foreground" aria-hidden />
            </div>
            <div className="space-y-1">
                <h1 className="text-lg font-semibold">Sem acesso</h1>
                <p className="text-sm text-muted-foreground">Sua conta não tem permissão para esta tela. Peça acesso a um administrador.</p>
            </div>
            <Button asChild size="sm" variant="outline">
                <Link href={HOME_HREF}>Voltar ao início</Link>
            </Button>
        </main>
    )
}
