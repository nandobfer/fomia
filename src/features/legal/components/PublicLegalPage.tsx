import Link from "next/link"
import type { LegalVersionDto } from "@nandobfer/integracoes/termos"
import { Markdown } from "@/components/ui/markdown"
import { APP_NAME } from "@/lib/app"

const link = "text-sm text-primary underline underline-offset-2 hover:opacity-80"

const formatDate = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" }).format(new Date(iso))

/** Página pública (sem sessão) de `/termos` e `/privacidade`: sempre a versão vigente. Sem publicação, avisa. */
export function PublicLegalPage({ title, legal, pick }: { title: string; legal: LegalVersionDto | null; pick: "termosDeUso" | "politicaPrivacidade" }) {
    return (
        <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-6 px-4 py-10 md:px-8">
            <Link href="/" className="self-start text-lg font-bold tracking-tight">
                {APP_NAME}
            </Link>
            <header className="space-y-1">
                <h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>
                {legal && (
                    <p className="text-sm text-muted-foreground">
                        Versão {legal.versao}, publicada em {formatDate(legal.publicadoEm)}.
                    </p>
                )}
            </header>
            <article className="rounded-xl border border-border bg-card p-4 sm:p-6">{legal ? <Markdown>{legal[pick]}</Markdown> : <p className="text-sm text-muted-foreground">Documento ainda não publicado.</p>}</article>
            <nav aria-label="Documentos" className="flex flex-wrap gap-4">
                <Link href="/termos" className={link}>
                    Termos de uso
                </Link>
                <Link href="/privacidade" className={link}>
                    Política de privacidade
                </Link>
                <Link href="/" className={link}>
                    Página inicial
                </Link>
            </nav>
        </main>
    )
}
