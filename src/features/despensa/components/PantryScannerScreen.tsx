"use client"

import { useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { isDeviceOffline, networkErrorMessage, OFFLINE_ERROR_MESSAGE } from "@/lib/api"
import { CAMERA_ERROR_MESSAGES, useBarcodeScanner } from "../hooks/useBarcodeScanner"
import { fetchItemByBarcode, usePantryAgentAvailability, usePantryCategories, usePantryItems, usePantrySubmission } from "../hooks/usePantry"
import { scannedCode } from "../scanner/codes"
import { createScanGate } from "../scanner/scan-gate"
import type { PantryItemDto } from "../types"
import { ScannedItemSheet } from "./ScannedItemSheet"
import { ScannedUnknownSheet } from "./ScannedUnknownSheet"
import { ScannerOverlay } from "./ScannerOverlay"
import { TypedBarcodeSheet } from "./TypedBarcodeSheet"

/** Painel aberto sobre a câmera (com qualquer um deles a câmera fica desligada). */
export type ScannerPanel = { kind: "buscando"; codigo: string } | { kind: "cadastrado"; codigo: string; item: PantryItemDto } | { kind: "desconhecido"; codigo: string } | { kind: "digitando" }

const ALL = { busca: "", categorias: [] }

/**
 * Escaneador da Minha despensa (tela cheia, sem a casca): só a imagem da câmera com o overlay de leitor. Cada código
 * lido (ou digitado) é procurado na despensa da própria pessoa: cadastrado abre o painel de somar embalagens;
 * desconhecido abre o painel de fotos → leitura → conferência. Fechado o painel, a câmera volta a ler, e o mesmo código
 * só dispara de novo ao sair do quadro ou depois de 3 s. Um envio com produto escaneado pendente reabre o painel dele.
 */
export function PantryScannerScreen({ userId }: { userId: string }) {
    const queryClient = useQueryClient()
    const submission = usePantrySubmission(userId)
    const availability = usePantryAgentAvailability()
    const existing = usePantryItems(ALL)
    const categories = usePantryCategories()
    const videoRef = useRef<HTMLVideoElement>(null)
    const gate = useRef(createScanGate())
    const [opened, setOpened] = useState<ScannerPanel | null>(null)
    const [announcement, setAnnouncement] = useState("")
    /** Produto escaneado pendente já resolvido nesta tela (não reabre sozinho). */
    const [settledPending, setSettledPending] = useState<string | null>(null)
    const lookup = useRef(0)
    // Envio com produto escaneado pendente (saiu da página no meio): o painel dele reabre na etapa em que parou.
    const pending = submission.data?.escaneado?.codigo ?? null
    const panel: ScannerPanel | null = opened ?? (pending && settledPending !== pending ? { kind: "desconhecido", codigo: pending } : null)
    const setPanel = (next: ScannerPanel | null) => {
        setOpened(next)
        setAnnouncement(next ? (next.kind === "buscando" ? `Código ${next.codigo} lido` : "Câmera pausada") : "Câmera lendo")
    }

    const resolve = async (codigo: string) => {
        const ticket = ++lookup.current
        // Sem internet: avisa e continua lendo, sem abrir o "buscando" (FOM-9).
        if (isDeviceOffline()) {
            toast.error(OFFLINE_ERROR_MESSAGE)
            gate.current.lock(codigo, Date.now())
            setPanel(null)
            return
        }
        setPanel({ kind: "buscando", codigo })
        try {
            const item = await fetchItemByBarcode(queryClient, codigo)
            if (ticket !== lookup.current) return
            setPanel(item ? { kind: "cadastrado", codigo, item } : { kind: "desconhecido", codigo })
        } catch (error) {
            if (ticket !== lookup.current) return
            toast.error(networkErrorMessage(error) ?? "Não foi possível buscar o produto. Tente de novo.")
            gate.current.lock(codigo, Date.now())
            setPanel(null)
        }
    }

    /** Códigos de um quadro: normalizados e filtrados pelo bloqueio de repetição (o hook guarda a versão mais nova). */
    const onFrame = (raw: string[], now: number) => {
        const codes = raw.flatMap((value) => {
            const codigo = scannedCode(value)
            return codigo ? [codigo] : []
        })
        const codigo = gate.current.observe(codes, now)
        if (codigo) void resolve(codigo)
    }

    const camera = useBarcodeScanner({ videoRef, active: panel === null && !submission.isPending, onFrame })

    /** Fecha o painel do código e bloqueia a repetição dele; a câmera volta a ler. */
    const finish = (codigo: string | null) => {
        if (codigo) gate.current.lock(codigo, Date.now())
        if (pending) setSettledPending(pending)
        setPanel(null)
    }

    return (
        <div className="fixed inset-0 h-dvh w-full overflow-hidden bg-black" data-testid="pantry-scanner">
            <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" playsInline muted autoPlay aria-hidden />
            <ScannerOverlay
                error={camera.error ? CAMERA_ERROR_MESSAGES[camera.error] : null}
                running={camera.running}
                announcement={panel?.kind === "desconhecido" && !opened ? "Câmera pausada" : announcement}
                typeOpen={panel?.kind === "digitando"}
                onType={() => setPanel({ kind: "digitando" })}
            />
            <TypedBarcodeSheet open={panel?.kind === "digitando"} onClose={() => finish(null)} onSubmit={(codigo) => void resolve(codigo)} />
            {panel?.kind === "cadastrado" && (
                <ScannedItemSheet
                    key={`${panel.item.id}-${panel.codigo}`}
                    item={panel.item}
                    codigo={panel.codigo}
                    open
                    onClose={(outcome) => {
                        // Sumiu em outra aba (404): a busca é sempre refeita, então a próxima leitura já o trata como desconhecido.
                        if (outcome === "gone") void queryClient.invalidateQueries({ queryKey: ["despensa", "codigo", panel.codigo] })
                        finish(panel.codigo)
                    }}
                />
            )}
            {panel?.kind === "desconhecido" && (
                <ScannedUnknownSheet
                    key={panel.codigo}
                    codigo={panel.codigo}
                    open
                    submission={submission.data ?? null}
                    available={availability.data ? availability.data.disponivel : null}
                    stale={submission.isRefetchError}
                    existing={existing.data ?? []}
                    categories={categories.data ?? []}
                    onClose={() => finish(panel.codigo)}
                    onSwitch={(codigo) => setPanel({ kind: "desconhecido", codigo })}
                />
            )}
        </div>
    )
}
