"use client"

import { FieldTrigger } from "@/components/ui/field-trigger"
import { SearchPicker } from "@/components/ui/search-picker"
import { filterDeparaProducts } from "../../depara"
import type { PantryItemDto } from "../../types"
import { formatPackagingUnit } from "../../units"
import { PantryItemThumbnail } from "../PantryItemThumbnail"

/** Opção do seletor: a capa à esquerda e, abaixo do nome, o código de barras ou a embalagem. */
function ProductOption({ item }: { item: PantryItemDto }) {
    return (
        <span className="flex min-h-10 min-w-0 flex-1 items-center gap-3">
            <PantryItemThumbnail item={item} size="xs" />
            <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium">{item.nome}</span>
                <span className="truncate text-xs text-muted-foreground tabular-nums">{item.codigoBarras ?? formatPackagingUnit(item)}</span>
            </span>
        </span>
    )
}

interface ProductSearchPickerProps {
    id: string
    products: readonly PantryItemDto[]
    value: PantryItemDto | null
    disabled?: boolean
    invalid?: boolean
    /** Rótulo da busca para leitor de tela ("Produto de LEITE INT 1L"). */
    label: string
    onPick: (item: PantryItemDto) => void
}

/**
 * Seletor do produto da despensa no depara: o `SearchPicker` do projeto com o gatilho de campo (`FieldTrigger`, com a
 * capa e o nome do escolhido), filtro sem acento por nome, marca e nomes da nota e pelos dígitos do código de barras.
 */
export function ProductSearchPicker({ id, products, value, disabled, invalid, label, onPick }: ProductSearchPickerProps) {
    return (
        <SearchPicker
            trigger={
                <FieldTrigger
                    id={id}
                    className="h-auto min-h-11 py-1 md:min-h-9"
                    placeholder="Escolha o produto"
                    invalid={invalid}
                    disabled={disabled}
                    aria-label={value ? `${label}: ${value.nome}` : label}
                    value={
                        value ? (
                            <span className="flex min-w-0 items-center gap-2">
                                <PantryItemThumbnail item={value} size="xs" />
                                <span className="truncate">{value.nome}</span>
                            </span>
                        ) : undefined
                    }
                />
            }
            items={products}
            getKey={(item) => item.id}
            filterItems={filterDeparaProducts}
            renderItem={(item) => <ProductOption item={item} />}
            onPick={onPick}
            disabled={disabled}
            matchTriggerWidth
            placeholder="Nome, marca ou código"
            searchLabel={`Buscar ${label}`}
            listLabel="Produtos da despensa"
            emptyText="Nenhum produto na despensa ainda. Crie um produto novo."
            emptySearchText="Nenhum produto encontrado. Crie um produto novo."
            selectedKeys={value ? [value.id] : undefined}
        />
    )
}
