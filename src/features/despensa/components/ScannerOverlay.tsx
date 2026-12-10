"use client"

import type { Ref } from "react"
import Link from "next/link"
import { motion } from "framer-motion"
import { ArrowLeft, CameraOff, Keyboard } from "lucide-react"
import { textSwap } from "@/components/motion/presets"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { PANTRY_HREF } from "../scanner/routes"

/**
 * Camadas do leitor por cima da câmera: máscara escura em volta da janela de mira, os 4 cantos, a linha de varredura
 * (parada no centro com movimento reduzido), a instrução, "Voltar" no topo e "Digitar código" na base. As barras
 * encostam nas bordas da tela e compensam a área segura no próprio elemento. A máscara é preta por cima da imagem da
 * câmera (como o fundo dos painéis) e o texto é branco com sombra: os dois precisam ler sobre qualquer imagem. O
 * overlay não recebe toques (só os botões): o resto chega à prévia, para o foco ao tocar e a pinça.
 */

/** Sem leitura por esse tempo com a câmera ligada, a instrução vira a dica de distância (ms). */
export const SCANNER_HINT_MS = 4000
export const SCANNER_INSTRUCTION = "Aponte para o código de barras"
export const SCANNER_DISTANCE_HINT = "Não leu? Afaste um pouco o celular e use o zoom."
export const SCANNER_TOO_CLOSE = "Muito perto: afaste o celular até a imagem ficar nítida."
/** Dica de distância com a distância mínima de foco conhecida (cm). */
export const scannerDistanceHint = (cm: number) => `Não leu? Afaste o celular: esta câmera foca a partir de ~${cm} cm.`

/** Mensagem embaixo da mira: a normal, "muito perto" (imagem borrada) ou a dica de distância (nada lido há um tempo). */
export type ScannerHint = "normal" | "perto" | "distancia"

export function scannerInstruction(hint: ScannerHint, focusFromCm: number | null): string {
    if (hint === "perto") return SCANNER_TOO_CLOSE
    if (hint === "distancia") return focusFromCm === null ? SCANNER_DISTANCE_HINT : scannerDistanceHint(focusFromCm)
    return SCANNER_INSTRUCTION
}

/** Barra do topo: área segura de cima e dos lados. */
export const SCANNER_TOP_BAR_CLASS = "absolute inset-x-0 top-0 z-10 flex items-center pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]"
/** Barra da base: área segura de baixo e dos lados. */
export const SCANNER_BOTTOM_BAR_CLASS =
    "absolute inset-x-0 bottom-0 z-10 flex justify-center pb-[max(1.5rem,env(safe-area-inset-bottom))] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]"

const CORNER = "absolute h-8 w-8 border-primary"

interface ScannerOverlayProps {
    /** Mensagem de câmera indisponível (com ela, a mira dá lugar ao aviso). */
    error: string | null
    /** Câmera ligada e lendo. */
    running: boolean
    /** Texto anunciado ao leitor de tela (código lido, câmera pausada…). */
    announcement: string
    typeOpen: boolean
    onType: () => void
    /** Mensagem embaixo da mira (`scannerInstruction`). */
    hint?: ScannerHint
    /** Distância mínima de foco em cm, para a dica de distância; `null` sem ela (fica o texto genérico). */
    focusFromCm?: number | null
    /** A janela de mira, medida pelo leitor (zoom de abertura e recorte da nitidez). */
    aimRef?: Ref<HTMLDivElement>
}

export function ScannerOverlay({ error, running, announcement, typeOpen, onType, hint = "normal", focusFromCm = null, aimRef }: ScannerOverlayProps) {
    const instruction = scannerInstruction(hint, focusFromCm)
    return (
        <div role="region" aria-label="Escaneador de código de barras" className="pointer-events-none absolute inset-0 text-white" data-testid="scanner-overlay">
            <div className={SCANNER_TOP_BAR_CLASS}>
                <Button asChild variant="secondary" className="pointer-events-auto h-11 gap-2 shadow-md">
                    <Link href={PANTRY_HREF} replace>
                        <ArrowLeft className="h-4 w-4" aria-hidden />
                        Voltar
                    </Link>
                </Button>
            </div>

            {error ? (
                <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/70 px-6 text-center" data-testid="scanner-camera-error">
                    <CameraOff className="h-10 w-10" aria-hidden />
                    <p role="alert" className="max-w-xs text-base font-medium drop-shadow-md">
                        {error}
                    </p>
                </div>
            ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 px-6">
                    {/* Janela de mira: o `box-shadow` gigante escurece tudo em volta. */}
                    <div ref={aimRef} className="relative aspect-[16/9] w-full max-w-sm rounded-lg shadow-[0_0_0_100vmax] shadow-black/50" data-testid="scanner-frame" aria-hidden>
                        <span className={cn(CORNER, "left-0 top-0 rounded-tl-lg border-l-4 border-t-4")} />
                        <span className={cn(CORNER, "right-0 top-0 rounded-tr-lg border-r-4 border-t-4")} />
                        <span className={cn(CORNER, "bottom-0 left-0 rounded-bl-lg border-b-4 border-l-4")} />
                        <span className={cn(CORNER, "bottom-0 right-0 rounded-br-lg border-b-4 border-r-4")} />
                        {running && <span className="absolute inset-x-3 top-1/2 h-0.5 rounded-full bg-primary shadow-[0_0_12px] shadow-primary animate-scan-line motion-reduce:top-1/2 motion-reduce:animate-none" data-testid="scanner-line" />}
                    </div>
                    <motion.p key={instruction} variants={textSwap} initial="hidden" animate="visible" className="relative max-w-xs text-center text-base font-medium drop-shadow-md" data-testid="scanner-instruction">
                        {instruction}
                    </motion.p>
                </div>
            )}

            <div className={SCANNER_BOTTOM_BAR_CLASS}>
                <Button type="button" variant="secondary" className="pointer-events-auto h-11 gap-2 shadow-md" aria-haspopup="dialog" aria-expanded={typeOpen} onClick={onType}>
                    <Keyboard className="h-4 w-4" aria-hidden />
                    Digitar código
                </Button>
            </div>

            <p className="sr-only" aria-live="polite" role="status">
                {announcement}
            </p>
        </div>
    )
}
