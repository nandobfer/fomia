import Link from "next/link"
import { SearchX } from "lucide-react"
import { Button } from "@/components/ui/button"

/** Página não encontrada (fora da área logada). */
export default function NotFound() {
    return (
        <main className="flex min-h-screen w-full flex-col items-center justify-center gap-4 px-6 py-12 text-center">
            <div className="rounded-full bg-muted p-3">
                <SearchX className="h-6 w-6 text-muted-foreground" aria-hidden />
            </div>
            <div className="space-y-1">
                <h1 className="text-lg font-semibold">Página não encontrada</h1>
                <p className="text-sm text-muted-foreground">Não encontramos o endereço solicitado.</p>
            </div>
            <Button asChild size="sm" variant="outline">
                <Link href="/">Página inicial</Link>
            </Button>
        </main>
    )
}
