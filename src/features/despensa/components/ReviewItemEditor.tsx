"use client"

import { useId } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { AlertTriangle, Info, Plus, Star, X } from "lucide-react"
import { AnimatedDetails } from "@/components/motion/AnimatedDetails"
import { Collapse } from "@/components/motion/Collapse"
import { DURATION, listItem, popIn } from "@/components/motion/presets"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ChipInput } from "@/components/ui/chip-input"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { withBasePath } from "@/lib/base-path"
import { cn } from "@/lib/utils"
import { PANTRY_CONTENT_UNITS, PANTRY_CONTENT_UNIT_LABELS, PANTRY_MESSAGES, PANTRY_PACKAGE_LABELS, PANTRY_PACKAGE_TYPES, divergentPackagingMessage, willMergeMessage, type PantryContentUnit, type PantryPackageType } from "../constants"
import type { MergeTarget } from "../merge"
import { CONTENT_INCOMPLETE_MESSAGE, NUTRITION_FIELDS, reviewItemSchema, type ReviewItem } from "../schemas"
import type { PantrySubmissionPhotoDto } from "../types"
import { formatPackaging, formatPackagingUnit } from "../units"
import { DecimalInput } from "./DecimalInput"

/** Avisos de soma de um item da conferência: "Será somado a…" e, com o mesmo código e outra embalagem, a divergência. */
export function mergeTargetMessages(target: MergeTarget): string[] {
    const messages = [willMergeMessage(target.nome, formatPackaging(target))]
    if (target.divergente) messages.push(divergentPackagingMessage(target.nome, formatPackagingUnit(target)))
    return messages
}

/** Item da conferência em edição: a quantidade pode ficar vazia enquanto a pessoa digita. */
export type ReviewDraft = Omit<ReviewItem, "quantidade"> & { quantidade: number | null }

/** O que vai ao servidor: as linhas extras sem nome saem. */
export const reviewDraftPayload = (draft: ReviewDraft) => ({ ...draft, nutricionalExtra: draft.nutricionalExtra.filter((row) => row.nome.trim()) })

/** Mensagem de cada campo que falha no schema (além de nome, quantidade, embalagem e conteúdo, que têm a própria mensagem). */
const SCHEMA_FIELD_MESSAGES: Record<string, string> = {
    nome: "Revise o nome (até 120 caracteres)",
    categorias: "Revise as categorias (até 20, com até 40 caracteres cada)",
    marca: "Revise a marca (até 80 caracteres)",
    codigoBarras: "Revise o código de barras (até 40 caracteres)",
    nutricional: "Revise as informações nutricionais",
    nutricionalExtra: "Revise os outros dados da embalagem",
    fotos: "Revise as fotos do item",
    validade: "Revise a validade",
}
const BASIC_FIELDS = new Set(["quantidade", "embalagem", "conteudoValor", "conteudoUnidade"])
/** Valor do Select de unidade do conteúdo para "Sem conteúdo" (o Radix não aceita valor vazio). */
const NO_CONTENT = "sem-conteudo"

/**
 * Problemas que impedem salvar: nome, embalagens maior que zero, tipo da lista, conteúdo completo e qualquer outro campo que o schema
 * do salvar recusa. Fonte única: o destaque do cartão, o editor, o resumo e o botão de salvar usam esta lista.
 */
export function reviewDraftIssues(item: ReviewDraft): string[] {
    const issues: string[] = []
    if (!item.nome.trim()) issues.push("Informe o nome")
    if (item.quantidade === null || !(item.quantidade > 0)) issues.push("Informe uma quantidade maior que zero")
    if (!(PANTRY_PACKAGE_TYPES as readonly string[]).includes(item.embalagem)) issues.push("Escolha o tipo de embalagem")
    if ((item.conteudoValor === null) !== (item.conteudoUnidade === null)) issues.push(CONTENT_INCOMPLETE_MESSAGE)
    else if (item.conteudoValor !== null && !(item.conteudoValor > 0)) issues.push("O conteúdo precisa ser maior que zero")
    const parsed = reviewItemSchema.safeParse(reviewDraftPayload(item))
    if (parsed.success) return issues
    for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "")
        if (BASIC_FIELDS.has(field) || (field === "nome" && !item.nome.trim())) continue
        const message = SCHEMA_FIELD_MESSAGES[field] ?? "Revise os dados do item"
        if (!issues.includes(message)) issues.push(message)
    }
    // Recusa sem campo reconhecido e sem mensagem básica: nunca fica "incompleto" sem explicação.
    if (issues.length === 0) issues.push("Revise os dados do item")
    return issues
}

interface ReviewItemEditorProps {
    item: ReviewDraft
    photos: readonly PantrySubmissionPhotoDto[]
    mergeTarget: MergeTarget | null
    categorySuggestions: readonly string[]
    /** Produto novo de um item da nota (depara): o nome como impresso na nota, mostrado e guardado no produto. */
    nomeNota?: string | null
    disabled?: boolean
    onChange: (next: ReviewDraft) => void
}

/** Grade dos campos: uma coluna no celular, colunas que encolhem (`minmax(0,1fr)`) a partir de `sm`. */
export const REVIEW_EDITOR_GRID = "grid grid-cols-1 gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]"
/** Linha de "Outros dados da embalagem": nome em cima no celular; valor, unidade e remover embaixo. */
export const REVIEW_EXTRA_ROW_GRID = "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_5rem_auto]"
/** Botões pequenos do editor (fotos, linhas): 44 px no celular. */
const TOUCH_SMALL = "h-11 md:h-8"
/** Campos (texto, número, unidade): 44 px no celular, altura padrão a partir de `md`. */
export const TOUCH_FIELD = "h-11 md:h-9"
/** Opções das listas abertas (unidade): 44 px no celular. */
export const TOUCH_OPTION = "min-h-11 md:min-h-0"

const photoUrl = (id: string) => withBasePath(`/api/despensa/envio/fotos/${id}`)
const browserShows = (mediaType: string) => !mediaType.includes("heic") && !mediaType.includes("heif")

/** Todos os campos de um item proposto pela IA, com os avisos de soma e de "Não está na nota" (cada mudança vale na hora). */
export function ReviewItemEditor({ item, photos, mergeTarget, categorySuggestions, nomeNota = null, disabled, onChange }: ReviewItemEditorProps) {
    const id = useId()
    const issues = reviewDraftIssues(item)
    const set = <K extends keyof ReviewDraft>(key: K, value: ReviewDraft[K]) => onChange({ ...item, [key]: value })
    // Todas as fotos de embalagem do envio: as do item primeiro (na ordem dele), depois as que podem ser associadas.
    const embalagens = photos.filter((photo) => photo.tipo === "embalagem")
    const orderedPhotos = [...item.fotos.flatMap((fotoId) => embalagens.filter((photo) => photo.id === fotoId)), ...embalagens.filter((photo) => !item.fotos.includes(photo.id))]
    const togglePhoto = (photoId: string) => set("fotos", item.fotos.includes(photoId) ? item.fotos.filter((fotoId) => fotoId !== photoId) : [...item.fotos, photoId])
    const makeCover = (photoId: string) => set("fotos", [photoId, ...item.fotos.filter((fotoId) => fotoId !== photoId)])
    const title = item.nome.trim() || "Item sem nome"

    return (
        <section className="flex min-w-0 flex-col" data-invalid={issues.length > 0 || undefined} aria-label={title}>
            <Collapse show={item.foraDaNota}>
                <div>
                    <Badge variant="warning">{PANTRY_MESSAGES.notOnReceipt}</Badge>
                </div>
            </Collapse>

            <Collapse show={mergeTarget !== null}>
                {mergeTarget && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        {mergeTargetMessages(mergeTarget)[0]}
                    </p>
                )}
            </Collapse>
            <Collapse show={Boolean(mergeTarget?.divergente)}>
                {mergeTarget?.divergente && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-foreground" data-divergent>
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        {mergeTargetMessages(mergeTarget)[1]}
                    </p>
                )}
            </Collapse>
            <Collapse show={issues.length > 0}>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-destructive" role="alert">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    {issues.join(". ")}.
                </p>
            </Collapse>

            <div className={cn("mt-4", REVIEW_EDITOR_GRID)}>
                <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor={`${id}-nome`}>Nome</Label>
                    <Input className={TOUCH_FIELD} id={`${id}-nome`} value={item.nome} maxLength={120} disabled={disabled} aria-invalid={!item.nome.trim()} onChange={(event) => set("nome", event.target.value)} />
                </div>
                {nomeNota && (
                    <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
                        <Label htmlFor={`${id}-nota`}>Nome na nota</Label>
                        <Input className={TOUCH_FIELD} id={`${id}-nota`} value={nomeNota} readOnly aria-describedby={`${id}-nota-hint`} />
                        <p id={`${id}-nota-hint`} className="text-xs text-muted-foreground">
                            Guardado no produto para reconhecer as próximas notas.
                        </p>
                    </div>
                )}
                <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor={`${id}-qtd`}>Embalagens</Label>
                    <DecimalInput className={TOUCH_FIELD} id={`${id}-qtd`} value={item.quantidade} disabled={disabled} aria-invalid={item.quantidade === null || !(item.quantidade > 0)} onValueChange={(value) => set("quantidade", value)} />
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor={`${id}-emb`}>Tipo de embalagem</Label>
                    <Select value={item.embalagem} disabled={disabled} onValueChange={(value) => set("embalagem", value as PantryPackageType)}>
                        <SelectTrigger id={`${id}-emb`} className={cn("w-full", TOUCH_FIELD)}>
                            <SelectValue placeholder="Tipo de embalagem" />
                        </SelectTrigger>
                        <SelectContent>
                            {PANTRY_PACKAGE_TYPES.map((tipo) => (
                                <SelectItem key={tipo} value={tipo} className={TOUCH_OPTION}>
                                    {PANTRY_PACKAGE_LABELS[tipo].singular}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor={`${id}-cont`}>Conteúdo de cada embalagem</Label>
                    <DecimalInput
                        className={TOUCH_FIELD}
                        id={`${id}-cont`}
                        value={item.conteudoValor}
                        disabled={disabled}
                        aria-invalid={(item.conteudoValor === null) !== (item.conteudoUnidade === null) || (item.conteudoValor !== null && !(item.conteudoValor > 0))}
                        onValueChange={(value) => set("conteudoValor", value)}
                    />
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor={`${id}-cont-un`}>Unidade do conteúdo</Label>
                    <Select value={item.conteudoUnidade ?? NO_CONTENT} disabled={disabled} onValueChange={(value) => onChange(value === NO_CONTENT ? { ...item, conteudoUnidade: null, conteudoValor: null } : { ...item, conteudoUnidade: value as PantryContentUnit })}>
                        <SelectTrigger id={`${id}-cont-un`} className={cn("w-full", TOUCH_FIELD)}>
                            <SelectValue placeholder="Unidade do conteúdo" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={NO_CONTENT} className={TOUCH_OPTION}>
                                Sem conteúdo
                            </SelectItem>
                            {PANTRY_CONTENT_UNITS.map((unit) => (
                                <SelectItem key={unit} value={unit} className={TOUCH_OPTION}>
                                    {PANTRY_CONTENT_UNIT_LABELS[unit]}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor={`${id}-marca`}>Marca</Label>
                    <Input className={TOUCH_FIELD} id={`${id}-marca`} value={item.marca ?? ""} maxLength={80} disabled={disabled} onChange={(event) => set("marca", event.target.value || null)} />
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor={`${id}-ean`}>Código de barras</Label>
                    <Input className={TOUCH_FIELD} id={`${id}-ean`} value={item.codigoBarras ?? ""} maxLength={40} inputMode="numeric" disabled={disabled} onChange={(event) => set("codigoBarras", event.target.value || null)} />
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor={`${id}-validade`}>Validade</Label>
                    <Input className={TOUCH_FIELD} id={`${id}-validade`} type="date" value={item.validade ?? ""} disabled={disabled} onChange={(event) => set("validade", event.target.value || null)} />
                </div>
                <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor={`${id}-cat`}>Categorias</Label>
                    <ChipInput
                        id={`${id}-cat`}
                        touch
                        value={item.categorias}
                        disabled={disabled}
                        max={20}
                        placeholder="Digite e tecle Enter"
                        suggestions={categorySuggestions.filter((value) => !item.categorias.includes(value)).map((value) => ({ value, label: value }))}
                        onChange={(next) => set("categorias", next)}
                    />
                </div>
            </div>

            <AnimatedDetails className="mt-4 rounded-md border px-3 py-2" summaryClassName="flex min-h-11 cursor-pointer items-center text-sm font-medium" summary="Informações nutricionais">
                <div className={cn("mt-3", REVIEW_EDITOR_GRID)}>
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <Label htmlFor={`${id}-porcao`}>Porção</Label>
                        <DecimalInput className={TOUCH_FIELD} id={`${id}-porcao`} value={item.nutricional.porcaoValor} disabled={disabled} onValueChange={(value) => set("nutricional", { ...item.nutricional, porcaoValor: value })} />
                    </div>
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <Label htmlFor={`${id}-porcao-un`}>Unidade da porção</Label>
                        <Input className={TOUCH_FIELD} id={`${id}-porcao-un`} value={item.nutricional.porcaoUnidade ?? ""} maxLength={20} placeholder="g, ml…" disabled={disabled} onChange={(event) => set("nutricional", { ...item.nutricional, porcaoUnidade: event.target.value || null })} />
                    </div>
                    {NUTRITION_FIELDS.map((field) => (
                        <div key={field.key} className="flex min-w-0 flex-col gap-1.5">
                            <Label htmlFor={`${id}-${field.key}`}>
                                {field.label} ({field.unidade})
                            </Label>
                            <DecimalInput className={TOUCH_FIELD} id={`${id}-${field.key}`} value={item.nutricional[field.key]} disabled={disabled} onValueChange={(value) => set("nutricional", { ...item.nutricional, [field.key]: value !== null && value >= 0 ? value : null })} />
                        </div>
                    ))}
                </div>
                <div className="mt-4 flex flex-col gap-2">
                    <p className="text-xs font-medium text-muted-foreground">Outros dados da embalagem (vitaminas, minerais…)</p>
                    {/* Linhas sem id (chave = posição): só a entrada anima; uma saída animaria a última linha, não a removida. */}
                    <AnimatePresence initial={false}>
                        {item.nutricionalExtra.map((row, index) => (
                            <motion.div key={index} className={REVIEW_EXTRA_ROW_GRID} variants={listItem} initial="hidden" animate="visible">
                                <Input className={cn("col-span-3 sm:col-span-1", TOUCH_FIELD)} aria-label="Nome" value={row.nome} maxLength={80} disabled={disabled} onChange={(event) => set("nutricionalExtra", item.nutricionalExtra.map((current, i) => (i === index ? { ...current, nome: event.target.value } : current)))} />
                                <DecimalInput className={TOUCH_FIELD} aria-label="Valor" value={row.valor} disabled={disabled} onValueChange={(value) => set("nutricionalExtra", item.nutricionalExtra.map((current, i) => (i === index ? { ...current, valor: value ?? 0 } : current)))} />
                                <Input className={TOUCH_FIELD} aria-label="Unidade" value={row.unidade} maxLength={20} disabled={disabled} onChange={(event) => set("nutricionalExtra", item.nutricionalExtra.map((current, i) => (i === index ? { ...current, unidade: event.target.value } : current)))} />
                                <Button type="button" size="icon" variant="ghost" className="h-11 w-11 md:h-9 md:w-9" disabled={disabled} aria-label={`Remover ${row.nome || "linha"}`} onClick={() => set("nutricionalExtra", item.nutricionalExtra.filter((_, i) => i !== index))}>
                                    <X className="h-4 w-4" aria-hidden />
                                </Button>
                            </motion.div>
                        ))}
                    </AnimatePresence>
                    <Button type="button" size="sm" variant="outline" className={cn("self-start", TOUCH_SMALL)} disabled={disabled} onClick={() => set("nutricionalExtra", [...item.nutricionalExtra, { nome: "", valor: 0, unidade: "" }])}>
                        <Plus className="mr-1 h-4 w-4" aria-hidden />
                        Adicionar linha
                    </Button>
                </div>
            </AnimatedDetails>

            {embalagens.length > 0 && (
                <div className="mt-4 flex flex-col gap-2">
                    <p className="text-xs font-medium text-muted-foreground">Fotos da embalagem deste item (a primeira é a capa na lista)</p>
                    <ul className="flex flex-wrap gap-3">
                        {orderedPhotos.map((photo, index) => {
                            const position = item.fotos.indexOf(photo.id)
                            const selected = position >= 0
                            const name = photo.nome || `Foto ${index + 1}`
                            return (
                                <motion.li key={photo.id} layout="position" transition={{ layout: { duration: DURATION.base, ease: "easeOut" } }} className={cn("flex w-24 flex-col gap-1 motion-safe:transition-opacity motion-safe:duration-200", !selected && "opacity-60")} data-selected={selected || undefined}>
                                    <div className={cn("relative h-24 w-24 overflow-hidden rounded-md border bg-muted motion-safe:transition-colors motion-safe:duration-200", selected && "border-primary")}>
                                        {/* eslint-disable-next-line @next/next/no-img-element -- foto privada, servida pela API com a sessão da dona */}
                                        {browserShows(photo.mediaType) ? <img src={photoUrl(photo.id)} alt={name} className="h-full w-full object-cover" loading="lazy" /> : <span className="flex h-full items-center justify-center p-1 text-center text-xs text-muted-foreground">{name}</span>}
                                        <AnimatePresence initial={false}>
                                            {position === 0 && (
                                                <motion.span key="capa" className="absolute inset-x-0 bottom-0 bg-background/80 text-center text-xs" variants={popIn} initial="hidden" animate="visible" exit="exit">
                                                    Capa
                                                </motion.span>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                    <Button type="button" size="sm" variant={selected ? "outline" : "secondary"} className={cn("px-2 text-xs", TOUCH_SMALL)} disabled={disabled} aria-pressed={selected} aria-label={`${selected ? "Tirar" : "Usar"} ${name} ${selected ? "deste item" : "neste item"}`} onClick={() => togglePhoto(photo.id)}>
                                        {selected ? "Tirar" : "Usar"}
                                    </Button>
                                    {selected && position > 0 && (
                                        <Button type="button" size="sm" variant="ghost" className={cn("px-2 text-xs", TOUCH_SMALL)} disabled={disabled} aria-label={`Usar ${name} como capa`} onClick={() => makeCover(photo.id)}>
                                            <Star className="mr-1 h-3 w-3" aria-hidden />
                                            Capa
                                        </Button>
                                    )}
                                </motion.li>
                            )
                        })}
                    </ul>
                </div>
            )}
        </section>
    )
}
