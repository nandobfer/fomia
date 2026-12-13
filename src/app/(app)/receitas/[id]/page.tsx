import type { Metadata } from "next"
import { requirePagePermission } from "@/lib/auth/page"
import { RecipeDetailScreen } from "@/features/receitas/components/RecipeDetailScreen"

export const metadata: Metadata = { title: "Receita" }

/** Uma receita do livro (`recipes.use`; receita de outra pessoa: a API responde 404 e a tela volta ao livro). */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
    const auth = await requirePagePermission("recipes.use")
    const { id } = await params
    return <RecipeDetailScreen userId={auth.userId} id={id} />
}
