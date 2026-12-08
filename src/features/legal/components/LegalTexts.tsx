"use client"

import { Markdown } from "@/components/ui/markdown"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"

/** Termos de uso e política de privacidade em abas (somente leitura): tela de aceite. */
export function LegalTexts({ termosDeUso, politicaPrivacidade, scrollable = false }: { termosDeUso: string; politicaPrivacidade: string; scrollable?: boolean }) {
    const panel = (text: string) => (
        <div className={cn("rounded-md border border-border bg-background/60 p-4", scrollable && "max-h-[50vh] overflow-y-auto")}>
            <Markdown>{text}</Markdown>
        </div>
    )
    return (
        <Tabs defaultValue="termos" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="termos">Termos de uso</TabsTrigger>
                <TabsTrigger value="privacidade">Política de privacidade</TabsTrigger>
            </TabsList>
            <TabsContent value="termos">{panel(termosDeUso)}</TabsContent>
            <TabsContent value="privacidade">{panel(politicaPrivacidade)}</TabsContent>
        </Tabs>
    )
}
