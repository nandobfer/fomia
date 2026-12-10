import Link from "next/link"
import { ShieldX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SAFE_AREA_PAGE_PX_6, SAFE_AREA_PAGE_PY_12 } from "@/components/ui/safe-area"
import { cn } from "@/lib/utils"
import { HOME_HREF } from "@/features/layout/navigation"

/** 403 das páginas (`forbidden()` de `src/lib/auth/page.ts`): a conta não tem a permissão do Perfix. */
export default function Forbidden() {
    return (
        <main className={cn("flex min-h-[60vh] w-full flex-col items-center justify-center gap-4 text-center", SAFE_AREA_PAGE_PX_6, SAFE_AREA_PAGE_PY_12)}>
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
