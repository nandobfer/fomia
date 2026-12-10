"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { CameraDiagnostics, useCameraDiagnostics } from "@/components/ui/camera/camera-diagnostics"
import { CameraFocusRing } from "@/components/ui/camera/camera-focus-ring"
import { CameraZoomBadge } from "@/components/ui/camera/camera-zoom-badge"
import { useCameraGestures, type GesturePoint } from "@/components/ui/camera/use-camera-gestures"
import { useCameraZoom } from "@/components/ui/camera/use-camera-zoom"
import { useTapToFocus } from "@/components/ui/camera/use-tap-focus"
import { isDeviceOffline, networkErrorMessage, OFFLINE_ERROR_MESSAGE } from "@/lib/api"
import { SCANNER_DIGITAL_ZOOM_MAX, cameraControls, focusFromCm, minFocusDistanceOf, scannerOpeningZoom } from "@/lib/camera"
import { visibleFrameRect } from "@/lib/camera-frame"
import { CAMERA_ERROR_MESSAGES, useBarcodeScanner } from "../hooks/useBarcodeScanner"
import { fetchItemByBarcode, usePantryAgentAvailability, usePantryCategories, usePantryItems, usePantrySubmission } from "../hooks/usePantry"
import { scannedCode } from "../scanner/codes"
import { useScannerSharpness } from "../hooks/useScannerSharpness"
import { createScanGate } from "../scanner/scan-gate"
import type { PantryItemDto } from "../types"
import { ScannedItemSheet } from "./ScannedItemSheet"
import { ScannedUnknownSheet } from "./ScannedUnknownSheet"
import { SCANNER_HINT_MS, ScannerOverlay, type ScannerHint } from "./ScannerOverlay"
import { TypedBarcodeSheet } from "./TypedBarcodeSheet"

/** Painel aberto sobre a câmera (com qualquer um deles a câmera fica desligada). */
export type ScannerPanel = { kind: "buscando"; codigo: string } | { kind: "cadastrado"; codigo: string; item: PantryItemDto } | { kind: "desconhecido"; codigo: string } | { kind: "digitando" }

const ALL = { busca: "", categorias: [] }

/** Zoom de abertura e distância mínima de foco calculados para um track. */
interface ScannerOpening {
    track: MediaStreamTrack
    zoom: number
    minFocus: number | null
}

/** Centro da mira como ponto da prévia (o formato do toque); `null` sem as medidas. */
function aimCenter(preview: HTMLElement | null, aim: HTMLElement | null): GesturePoint | null {
    const view = preview?.getBoundingClientRect()
    const box = aim?.getBoundingClientRect()
    if (!view || !box || !(view.width > 0) || !(box.width > 0)) return null
    return { x: box.left - view.left + box.width / 2, y: box.top - view.top + box.height / 2, width: view.width, height: view.height }
}

/**
 * Zoom de abertura do track: a mira só fica cheia com o código na distância em que a lente foca (`scannerOpeningZoom`,
 * pela distância mínima de foco e pela fração do quadro que a mira cobre na tela).
 */
function openingFor(track: MediaStreamTrack, video: HTMLVideoElement | null, preview: HTMLElement | null, aim: HTMLElement | null): ScannerOpening {
    const controls = cameraControls(track)
    const minFocus = minFocusDistanceOf(controls)
    const view = preview?.getBoundingClientRect()
    const box = aim?.getBoundingClientRect()
    const visible = video && view ? visibleFrameRect({ videoWidth: video.videoWidth, videoHeight: video.videoHeight, viewWidth: view.width, viewHeight: view.height }) : null
    const frameFraction = visible && video && view && box && view.width > 0 && box.width > 0 ? (visible.width / video.videoWidth) * (box.width / view.width) : null
    return { track, minFocus, zoom: scannerOpeningZoom({ minFocus, frameFraction, sensorMax: controls.zoom?.max ?? null }) }
}

/**
 * Escaneador da Minha despensa (tela cheia, sem a casca): só a imagem da câmera com o overlay de leitor. Cada código
 * lido (ou digitado) é procurado na despensa da própria pessoa: cadastrado abre o painel de somar embalagens;
 * desconhecido abre o painel de fotos → leitura → conferência. Fechado o painel, a câmera volta a ler, e o mesmo código
 * só dispara de novo ao sair do quadro ou depois de 3 s. Um envio com produto escaneado pendente reabre o painel dele.
 * Como na câmera da foto: tocar foca no ponto, a pinça aproxima e o duplo toque volta ao zoom de abertura, calculado
 * pela distância mínima de foco da lente (a mira fica cheia onde a lente foca). A nitidez da mira é medida: borrada,
 * a instrução pede para afastar e o leitor reinicia o foco sozinho; sem leitura por alguns segundos, a instrução diz
 * a partir de quantos centímetros a câmera foca. `?diagnostico=camera` mostra o painel de diagnóstico.
 */
export function PantryScannerScreen({ userId }: { userId: string }) {
    const queryClient = useQueryClient()
    const submission = usePantrySubmission(userId)
    const availability = usePantryAgentAvailability()
    const existing = usePantryItems(ALL)
    const categories = usePantryCategories()
    const videoRef = useRef<HTMLVideoElement>(null)
    const previewRef = useRef<HTMLDivElement>(null)
    const aimRef = useRef<HTMLDivElement>(null)
    /** Zoom digital da prévia, lido pelo laço de leitura e pela medida de nitidez a cada quadro. */
    const digitalZoom = useRef(1)
    const pinchingNow = useRef(false)
    const [opening, setOpening] = useState<ScannerOpening | null>(null)
    const diagnostics = useCameraDiagnostics()
    const gate = useRef(createScanGate())
    const [opened, setOpened] = useState<ScannerPanel | null>(null)
    const [announcement, setAnnouncement] = useState("")
    /** Produto escaneado pendente já resolvido nesta tela (não reabre sozinho). */
    const [settledPending, setSettledPending] = useState<string | null>(null)
    /** Quadros com algum código: cada um adia a dica de distância. */
    const [reads, setReads] = useState(0)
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

    /** Parte do quadro que a prévia mostra (cover e zoom digital): código fora dela não abre produto. */
    const visibleRegion = () => {
        const video = videoRef.current
        const view = previewRef.current?.getBoundingClientRect()
        if (!video || !view) return null
        return visibleFrameRect({ videoWidth: video.videoWidth, videoHeight: video.videoHeight, viewWidth: view.width, viewHeight: view.height, digitalZoom: digitalZoom.current })
    }
    const camera = useBarcodeScanner({
        videoRef,
        active: panel === null && !submission.isPending,
        visibleRegion,
        onFrame: (codes, now) => {
            if (codes.length > 0) setReads((count) => count + 1)
            onFrame(codes, now)
        },
        onTrack: (track) => setOpening(openingFor(track, videoRef.current, previewRef.current, aimRef.current)),
    })
    const current = opening && opening.track === camera.track ? opening : null
    const zoom = useCameraZoom(camera.track, { initial: current?.zoom ?? scannerOpeningZoom({ minFocus: null, frameFraction: null, sensorMax: null }), digitalMax: SCANNER_DIGITAL_ZOOM_MAX })
    useEffect(() => {
        digitalZoom.current = zoom.digitalZoom
    }, [zoom.digitalZoom])
    const focus = useTapToFocus({ videoRef, track: camera.track, digitalZoom: zoom.digitalZoom })
    const sharpness = useScannerSharpness({
        videoRef,
        previewRef,
        aimRef,
        digitalZoom,
        running: camera.running,
        reads,
        pinching: useCallback(() => pinchingNow.current, []),
        focusBusy: focus.busy,
        // No centro real da mira (que fica acima do centro da prévia, junto com o texto), pelo mesmo caminho do toque.
        onRefocus: () => focus.refocus(aimCenter(previewRef.current, aimRef.current)),
    })
    const gestures = useCameraGestures({
        onTap: (point) => {
            if (!camera.running) return
            // O toque tem prioridade: o refoco automático não cancela a busca do ponto escolhido.
            sharpness.manualFocus()
            focus.onTap(point)
        },
        onDoubleTap: () => camera.running && zoom.reset(),
        onPinchStart: () => {
            if (!camera.running) return
            pinchingNow.current = true
            focus.settle()
            zoom.start()
        },
        onPinch: (scale) => camera.running && zoom.pinch(scale),
        onPinchEnd: () => {
            pinchingNow.current = false
            if (camera.running) zoom.end()
        },
    })

    // Dica de distância: câmera ligada e nenhum código no quadro por `SCANNER_HINT_MS`; cada leitura recomeça a espera.
    const [hint, setHint] = useState(false)
    useEffect(() => {
        if (!camera.running) return
        const timer = setTimeout(() => setHint(true), SCANNER_HINT_MS)
        return () => {
            clearTimeout(timer)
            setHint(false)
        }
    }, [camera.running, reads])
    const instructionHint: ScannerHint = !camera.running ? "normal" : sharpness.blurry ? "perto" : hint ? "distancia" : "normal"
    /** Fecha o painel do código e bloqueia a repetição dele; a câmera volta a ler. */
    const finish = (codigo: string | null) => {
        if (codigo) gate.current.lock(codigo, Date.now())
        if (pending) setSettledPending(pending)
        setPanel(null)
    }

    return (
        <div className="fixed inset-0 h-dvh w-full overflow-hidden bg-black" data-testid="pantry-scanner">
            <div ref={previewRef} className="absolute inset-0 touch-none select-none overflow-hidden" data-testid="scanner-preview" {...gestures}>
                <video
                    ref={videoRef}
                    className="absolute inset-0 h-full w-full origin-center object-cover"
                    style={zoom.digitalZoom > 1 ? { transform: `scale(${zoom.digitalZoom})` } : undefined}
                    playsInline
                    muted
                    autoPlay
                    aria-hidden
                    data-testid="scanner-video"
                />
            </div>
            <ScannerOverlay
                aimRef={aimRef}
                hint={instructionHint}
                focusFromCm={current?.minFocus != null ? focusFromCm(current.minFocus) : null}
                error={camera.error ? CAMERA_ERROR_MESSAGES[camera.error] : null}
                running={camera.running}
                announcement={panel?.kind === "desconhecido" && !opened ? "Câmera pausada" : announcement}
                typeOpen={panel?.kind === "digitando"}
                onType={() => setPanel({ kind: "digitando" })}
            />
            {/* Acima da máscara do overlay; a prévia e o leitor ocupam a mesma área, então o ponto vale para os dois. */}
            {camera.running && focus.ring && <CameraFocusRing key={focus.ring.id} x={focus.ring.x} y={focus.ring.y} />}
            {camera.running && <CameraZoomBadge factor={zoom.factor} visible={zoom.badge} />}
            {diagnostics && (
                <CameraDiagnostics
                    track={camera.track}
                    extra={() => ({
                        "zoom de abertura": current ? `${current.zoom.toFixed(1)}×` : "—",
                        "zoom atual": `${zoom.factor.toFixed(1)}× (${zoom.digitalZoom > 1 ? "digital" : "sensor ou 1×"})`,
                        nitidez: sharpness.score.current === null ? "—" : sharpness.score.current.toFixed(3),
                        "leitura (ms)": camera.stats.current.detectMs === null ? "—" : camera.stats.current.detectMs.toFixed(0),
                    })}
                />
            )}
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
