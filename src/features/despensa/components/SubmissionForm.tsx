"use client"

import { useId, type ReactNode } from "react"
import { Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Collapse } from "@/components/motion/Collapse"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { Label } from "@/components/ui/label"
import type { PhotoRejection } from "@/components/ui/photo-picker"
import { Textarea } from "@/components/ui/textarea"
import { PANTRY_MESSAGES, PANTRY_TEXT_MAX_LENGTH, type PantryPhotoKind } from "../constants"
import { ComposerCompact, PHOTO_ACTIONS } from "./ComposerCompact"
import { ComposerNotice, ComposerReadError, ComposerReading } from "./ComposerStatus"

interface SubmissionFormProps {
    texto: string
    onTextoChange: (texto: string) => void
    expanded: boolean
    onExpand: () => void
    processing: boolean
    locked: boolean
    stale: boolean
    uploading: boolean
    readError: boolean
    noItems: boolean
    unavailable: boolean
    kind: PantryPhotoKind | null
    summary: string | null
    onRetry: () => void
    onRefresh?: () => void
    onAdd: (files: File[], tipo: PantryPhotoKind) => void
    onReject: (file: File, reason: PhotoRejection) => void
    /** Seção de fotos (`PhotoPicker`) de um tipo, no envio expandido. */
    picker: (tipo: PantryPhotoKind, label: string) => ReactNode
}

/**
 * Corpo do modal do envio: avisos, o campo "O que você comprou?", o envio fechado (os dois botões, um por linha) ou o
 * expandido (seções de fotos e dicas). Só apresentação: o estado vive no `SubmissionComposer`, que continua montado
 * com o modal fechado. As ações do expandido ("Descartar envio" e "Ler com IA") ficam no rodapé do painel.
 */
export function SubmissionForm({ texto, onTextoChange, expanded, onExpand, processing, locked, stale, uploading, readError, noItems, unavailable, kind, summary, onRetry, onRefresh, onAdd, onReject, picker }: SubmissionFormProps) {
    const id = useId()
    return (
        <section aria-label={PANTRY_MESSAGES.composerTitle} className="flex min-w-0 flex-col gap-3">
            {/* Atualização em segundo plano que falhou não desmonta o envio (o texto digitado só existe nele): só avisa. */}
            <Collapse show={stale}>
                <div role="status" className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <span>Não foi possível atualizar o envio. O que você digitou continua aqui.</span>
                    {onRefresh && (
                        <Button type="button" size="sm" variant="outline" className="h-11 md:h-8" onClick={onRefresh}>
                            Tentar novamente
                        </Button>
                    )}
                </div>
            </Collapse>
            <PresenceSwap swapKey={processing ? "lendo" : "envio"}>
                {processing ? (
                    <ComposerReading />
                ) : (
                    <div className="flex min-w-0 flex-col gap-3">
                        <Collapse show={readError}>
                            <ComposerReadError disabled={locked || stale} onRetry={onRetry} />
                        </Collapse>
                        <Collapse show={noItems}>
                            <ComposerNotice>{PANTRY_MESSAGES.noItems}</ComposerNotice>
                        </Collapse>
                        <Collapse show={unavailable}>
                            <ComposerNotice>{PANTRY_MESSAGES.agentUnavailable}</ComposerNotice>
                        </Collapse>
                        <div className="flex min-w-0 flex-col gap-1.5">
                            <Label htmlFor={`${id}-texto`} className="flex items-center gap-2 text-sm font-semibold">
                                <Sparkles className="h-4 w-4 text-primary" aria-hidden />
                                O que você comprou?
                            </Label>
                            <Textarea
                                id={`${id}-texto`}
                                rows={expanded ? 4 : 1}
                                maxLength={PANTRY_TEXT_MAX_LENGTH}
                                value={texto}
                                disabled={locked}
                                className={expanded ? undefined : "min-h-11 resize-none"}
                                placeholder='Ex.: "comprei 2 kg de arroz e uma dúzia de ovos" ou "comprei 3 destes"'
                                onFocus={onExpand}
                                onChange={(event) => {
                                    onTextoChange(event.target.value)
                                    onExpand()
                                }}
                            />
                        </div>
                        <Collapse show={!expanded} className="-mt-3 pt-3">
                            <ComposerCompact summary={summary} disabled={locked} kind={kind} onAdd={onAdd} onReject={onReject} />
                        </Collapse>
                        {/* Expandir abre a altura; com movimento reduzido, troca na hora (`Collapse`). */}
                        <Collapse show={expanded} className="flex flex-col gap-5" testId="composer-expanded">
                            {/* Só a seção do tipo do envio; sem fotos, as duas. */}
                            {PHOTO_ACTIONS.filter((action) => kind === null || kind === action.tipo).map((action) => picker(action.tipo, action.section))}
                            <Collapse show={kind !== null} className="-mt-5 pt-5">
                                <p className="text-xs text-muted-foreground">{PANTRY_MESSAGES.kindMismatch}</p>
                            </Collapse>
                            <Collapse show={uploading} className="-mt-5 pt-5">
                                <p className="text-xs text-muted-foreground">Aguarde as fotos terminarem de subir para ler ou descartar o envio.</p>
                            </Collapse>
                            <Collapse show={stale} className="-mt-5 pt-5">
                                <p className="text-xs text-muted-foreground">Atualize o envio para ler com IA.</p>
                            </Collapse>
                        </Collapse>
                    </div>
                )}
            </PresenceSwap>
        </section>
    )
}
