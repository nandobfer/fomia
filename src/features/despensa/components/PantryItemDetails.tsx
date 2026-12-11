import { AnimatedDetails } from "@/components/motion/AnimatedDetails"
import { Badge } from "@/components/ui/badge"
import { NUTRITION_FIELDS } from "../schemas"
import type { PantryItemDto } from "../types"
import { formatPackagingUnit, formatQuantity } from "../units"

/** Validade `AAAA-MM-DD` como "31/03/2027". */
export const formatValidade = (value: string) => value.split("-").reverse().join("/")

/**
 * Detalhes só de leitura do item salvo: embalagem (tipo e conteúdo de uma), marca, validade, o nome na nota mais recente,
 * categorias, código de barras e as informações nutricionais recolhidas (só quando há algum dado).
 */
export function PantryItemDetails({ item }: { item: PantryItemDto }) {
    const rows = [
        ...(item.nutricional.porcaoValor !== null ? [{ label: "Porção", value: `${formatQuantity(item.nutricional.porcaoValor)}${item.nutricional.porcaoUnidade ? ` ${item.nutricional.porcaoUnidade}` : ""}` }] : []),
        ...NUTRITION_FIELDS.flatMap((field) => {
            const value = item.nutricional[field.key]
            return value === null ? [] : [{ label: field.label, value: `${formatQuantity(value)} ${field.unidade}` }]
        }),
        ...item.nutricionalExtra.map((row) => ({ label: row.nome, value: `${formatQuantity(row.valor)} ${row.unidade}`.trim() })),
    ]
    return (
        <div className="flex min-w-0 flex-col gap-3 text-sm">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
                <dt className="text-muted-foreground">Embalagem</dt>
                <dd className="min-w-0 break-words">{formatPackagingUnit(item)}</dd>
                {item.marca && (
                    <>
                        <dt className="text-muted-foreground">Marca</dt>
                        <dd className="min-w-0 break-words">{item.marca}</dd>
                    </>
                )}
                {item.validade && (
                    <>
                        <dt className="text-muted-foreground">Validade</dt>
                        <dd className="min-w-0 tabular-nums">{formatValidade(item.validade)}</dd>
                    </>
                )}
                {item.nomesNota.length > 0 && (
                    <>
                        <dt className="text-muted-foreground">Nome na nota</dt>
                        <dd className="min-w-0 break-words">{item.nomesNota[item.nomesNota.length - 1]}</dd>
                    </>
                )}
                {item.codigoBarras && (
                    <>
                        <dt className="text-muted-foreground">Código de barras</dt>
                        <dd className="min-w-0 break-all tabular-nums">{item.codigoBarras}</dd>
                    </>
                )}
                {item.categorias.length > 0 && (
                    <>
                        <dt className="text-muted-foreground">Categorias</dt>
                        <dd className="flex min-w-0 flex-wrap gap-1">
                            {item.categorias.map((categoria) => (
                                <Badge key={categoria} variant="secondary">
                                    {categoria}
                                </Badge>
                            ))}
                        </dd>
                    </>
                )}
            </dl>
            {rows.length > 0 && (
                <AnimatedDetails className="rounded-md border px-3" summaryClassName="flex min-h-11 cursor-pointer items-center font-medium" summary="Informações nutricionais">
                    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 pb-3">
                        {rows.map((row, index) => (
                            <div key={`${row.label}-${index}`} className="contents">
                                <dt className="min-w-0 break-words text-muted-foreground">{row.label}</dt>
                                <dd className="tabular-nums">{row.value}</dd>
                            </div>
                        ))}
                    </dl>
                </AnimatedDetails>
            )}
        </div>
    )
}
