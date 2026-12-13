"use client"

import { BookOpen, ChevronDown, SearchX } from "lucide-react"
import { useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { EmptyState } from "@/components/feedback/EmptyState"
import { ErrorState } from "@/components/feedback/ErrorState"
import { Collapse } from "@/components/motion/Collapse"
import { PresenceSwap, TextSwap } from "@/components/motion/PresenceSwap"
import { listItem } from "@/components/motion/presets"
import { SearchInput } from "@/components/list/SearchInput"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch"
import { useInfiniteScroll } from "@/hooks/useInfiniteScroll"
import { urlFilterCodecs, useUrlFilters, type UrlFilterSchema } from "@/hooks/useUrlFilters"
import { cn } from "@/lib/utils"
import { RECIPE_MESSAGES, RECIPE_RATING_FILTERS, RECIPE_RATING_FILTER_LABELS, RECIPE_SORTS, RECIPE_SORT_LABELS, type RestrictionOption } from "../constants"
import { isGenerationBusy, useDiscardGeneration, useRecipeBook, useRetryGeneration, type BookFilters } from "../hooks/useRecipes"
import type { RecipeGenerationDto } from "../types"
import { ChoiceChips } from "./ChoiceChips"
import { GenerationCard, RecipeCard } from "./RecipeCard"
import { RECIPE_TEXT_INPUT_ID } from "./RecipeComposer"

export const BOOK_DEFAULTS: BookFilters = { busca: "", ordem: "recentes", nota: "qualquer", restricoes: [] }
const BOOK_SCHEMA: UrlFilterSchema<BookFilters> = { busca: urlFilterCodecs.string(), ordem: urlFilterCodecs.string(RECIPE_SORTS), nota: urlFilterCodecs.string(RECIPE_RATING_FILTERS), restricoes: urlFilterCodecs.strings() }
const GRID_CLASS = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3"

const plural = (count: number) => `${count} ${count === 1 ? "receita" : "receitas"}`

interface RecipeBookProps {
    restricoes: readonly RestrictionOption[]
    generations: readonly RecipeGenerationDto[]
}

/**
 * Livro de receitas: busca por título, ordem ("Mais recentes" ou "Mais bem avaliadas"), filtros por nota e por
 * restrições (todas as marcadas), combinados e guardados na URL; os pedidos ao chef ("Gerando…" ou com falha) no
 * topo; rolagem infinita de 24 em 24. Ao trocar a busca ou o filtro, o resultado anterior fica esmaecido.
 */
export function RecipeBook({ restricoes, generations }: RecipeBookProps) {
    const [filters, setFilters, resetFilters] = useUrlFilters(BOOK_DEFAULTS, BOOK_SCHEMA)
    const [searchText, setSearchText] = useDebouncedSearch(filters.busca, (busca) => setFilters((current) => ({ ...current, busca })), 300)
    const [showFilters, setShowFilters] = useState(filters.nota !== "qualquer" || filters.restricoes.length > 0)
    const book = useRecipeBook(filters)
    const retry = useRetryGeneration()
    const discard = useDiscardGeneration()
    const busy = isGenerationBusy(generations)
    const pending = generations.filter((row) => row.tipo === "criar")
    const recipes = book.data?.pages.flatMap((page) => page.itens) ?? []
    const total = book.data?.pages[0]?.total
    const activeFilters = (filters.nota !== "qualquer" ? 1 : 0) + filters.restricoes.length
    const filtered = Boolean(filters.busca.trim()) || activeFilters > 0
    const { sentinelRef, supported } = useInfiniteScroll({ onLoadMore: () => void book.fetchNextPage(), disabled: !book.hasNextPage || book.isFetchingNextPage || book.isFetchNextPageError })
    const state = book.isPending ? "carregando" : book.isError && !book.data ? "erro" : recipes.length === 0 && pending.length === 0 ? (filtered ? "sem-resultado" : "vazio") : "lista"

    return (
        <section aria-labelledby="livro-de-receitas" className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2">
                <h2 id="livro-de-receitas" className="text-base font-semibold">
                    Livro de receitas
                </h2>
                {total !== undefined && (
                    <span className="text-sm text-muted-foreground">
                        <TextSwap value={plural(total)} />
                    </span>
                )}
            </div>
            <div className="flex flex-col gap-2">
                <SearchInput value={searchText} onChange={setSearchText} placeholder="Buscar por título" label="Buscar no livro de receitas" className="[&_input]:h-11 md:[&_input]:h-9" />
                <div className="flex flex-wrap items-center gap-2">
                    <ChoiceChips label="Ordem" scroll options={RECIPE_SORTS.map((value) => ({ value, label: RECIPE_SORT_LABELS[value] }))} selected={[filters.ordem]} onToggle={(ordem) => setFilters((current) => ({ ...current, ordem }))} />
                    <Button type="button" variant="ghost" className="h-11 md:h-9" aria-expanded={showFilters} aria-controls="livro-filtros" onClick={() => setShowFilters((current) => !current)}>
                        Filtros{activeFilters ? ` (${activeFilters})` : ""}
                        <ChevronDown className={cn("motion-safe:transition-transform", showFilters && "rotate-180")} aria-hidden />
                    </Button>
                </div>
                <Collapse show={showFilters}>
                    <div id="livro-filtros" className="flex flex-col gap-3 pb-1">
                        <div className="flex flex-col gap-1.5">
                            <span className="text-sm font-medium">Nota</span>
                            <ChoiceChips label="Filtrar por nota" scroll options={RECIPE_RATING_FILTERS.map((value) => ({ value, label: RECIPE_RATING_FILTER_LABELS[value] }))} selected={[filters.nota]} onToggle={(nota) => setFilters((current) => ({ ...current, nota }))} />
                        </div>
                        {restricoes.length > 0 && (
                            <div className="flex flex-col gap-1.5">
                                <span className="text-sm font-medium">Restrições</span>
                                <ChoiceChips
                                    label="Filtrar por restrições"
                                    scroll
                                    options={restricoes.map((option) => ({ value: option.chave, label: option.rotulo }))}
                                    selected={filters.restricoes}
                                    onToggle={(chave) => setFilters((current) => ({ ...current, restricoes: current.restricoes.includes(chave) ? current.restricoes.filter((item) => item !== chave) : [...current.restricoes, chave] }))}
                                />
                            </div>
                        )}
                    </div>
                </Collapse>
            </div>
            <PresenceSwap swapKey={state}>
                {state === "carregando" ? (
                    <div className={GRID_CLASS} aria-label="Carregando o livro de receitas">
                        {Array.from({ length: 3 }, (_, index) => (
                            <Skeleton key={index} className="h-36 w-full rounded-2xl" />
                        ))}
                    </div>
                ) : state === "erro" ? (
                    <ErrorState title="Não foi possível carregar o livro de receitas" onRetry={() => void book.refetch()} />
                ) : state === "vazio" ? (
                    <EmptyState icon={BookOpen} title={RECIPE_MESSAGES.emptyBook} description={RECIPE_MESSAGES.emptyBookHint} actionLabel="Pedir uma receita" onAction={() => document.getElementById(RECIPE_TEXT_INPUT_ID)?.focus()} />
                ) : state === "sem-resultado" ? (
                    <EmptyState icon={SearchX} title={RECIPE_MESSAGES.noResults} description="Mude a busca ou os filtros." actionLabel="Limpar filtros" onAction={resetFilters} />
                ) : (
                    <div className="flex flex-col gap-3">
                        <ul data-testid="recipe-book" aria-busy={book.isPlaceholderData || undefined} className={cn(GRID_CLASS, "motion-safe:transition-opacity motion-safe:duration-200", book.isPlaceholderData && "opacity-60")}>
                            <AnimatePresence initial={false}>
                                {pending.map((generation) => (
                                    <motion.li key={generation.id} layout="position" variants={listItem} initial="hidden" animate="visible" exit="exit">
                                        <GenerationCard
                                            generation={generation}
                                            busy={busy}
                                            pending={(retry.isPending && retry.variables === generation.id) || (discard.isPending && discard.variables === generation.id)}
                                            onRetry={() => retry.mutate(generation.id)}
                                            onDiscard={() => discard.mutate(generation.id)}
                                        />
                                    </motion.li>
                                ))}
                                {recipes.map((recipe) => (
                                    <motion.li key={recipe.id} layout="position" variants={listItem} initial="hidden" animate="visible" exit="exit">
                                        <RecipeCard recipe={recipe} />
                                    </motion.li>
                                ))}
                            </AnimatePresence>
                        </ul>
                        {recipes.length === 0 && filtered && (
                            // Pedidos (em andamento ou com falha) não são receitas: o filtro sem resultado mantém o "Limpar filtros".
                            <EmptyState icon={SearchX} title={RECIPE_MESSAGES.noResults} description="Mude a busca ou os filtros." actionLabel="Limpar filtros" onAction={resetFilters} />
                        )}
                        {book.hasNextPage && <div ref={sentinelRef} aria-hidden className="h-px" />}
                        {book.hasNextPage && (!supported || book.isFetchNextPageError) && (
                            <Button type="button" variant="outline" className="h-11 self-center md:h-9" disabled={book.isFetchingNextPage} onClick={() => void book.fetchNextPage()}>
                                {book.isFetchNextPageError ? "Tentar carregar mais" : "Carregar mais"}
                            </Button>
                        )}
                        {book.isFetchingNextPage && <Skeleton className="h-36 w-full rounded-2xl" aria-label="Carregando mais receitas" />}
                    </div>
                )}
            </PresenceSwap>
        </section>
    )
}
