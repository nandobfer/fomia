"use client"

import { useEffect, useId, useRef, useState } from "react"
import axios from "axios"
import { Loader2, RotateCw, Sparkles } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Label } from "@/components/ui/label"
import { PhotoPicker, type PhotoPickerItem, type PhotoRejection } from "@/components/ui/photo-picker"
import { Textarea } from "@/components/ui/textarea"
import { withBasePath } from "@/lib/base-path"
import { PANTRY_MESSAGES, PANTRY_PHOTO_MAX_BYTES, PANTRY_PHOTO_MIME_TYPES, PANTRY_TEXT_MAX_LENGTH, type PantryPhotoKind } from "../constants"
import { useAddPantryPhoto, useCancelPantrySubmission, useOpenPantryDraft, useReadPantrySubmission, useRemovePantryPhoto } from "../hooks/usePantry"
import type { PantrySubmissionDto } from "../types"

interface PendingUpload {
    localId: string
    tipo: PantryPhotoKind
    name: string
    previewUrl: string | null
}

const browserShows = (mediaType: string) => !mediaType.includes("heic") && !mediaType.includes("heif")
const rejectionMessage = (file: File, reason: PhotoRejection) => `${file.name}: ${reason === "size" ? PANTRY_MESSAGES.photoTooLarge : PANTRY_MESSAGES.photoInvalidType}`

interface SubmissionComposerProps {
    submission: PantrySubmissionDto | null
    /** `null` enquanto a disponibilidade do agente carrega. */
    available: boolean | null
    /**
     * A última atualização do envio falhou: o que a tela mostra pode não ser mais o envio aberto. O formulário e o texto
     * ficam, mas a leitura não começa até a atualização voltar.
     */
    stale?: boolean
}

/** Envio à IA: texto livre, fotos de nota fiscal e de embalagem (Galeria ou Câmera) e os estados da leitura. */
export function SubmissionComposer({ submission, available, stale = false }: SubmissionComposerProps) {
    const id = useId()
    const [texto, setTexto] = useState(submission?.texto ?? "")
    const [pending, setPending] = useState<PendingUpload[]>([])
    const [confirmDiscard, setConfirmDiscard] = useState(false)
    const queue = useRef(Promise.resolve())
    /**
     * Fila de fotos presa a UM rascunho: `envioId` é resolvido uma vez por lote (o rascunho mostrado ao enfileirar ou,
     * sem ele, o que `POST /despensa/envio` devolve ANTES do primeiro upload) e toda foto sai com ele. Se a abertura falha,
     * o lote inteiro é encerrado com aviso (nunca repete o POST, que poderia devolver outro rascunho). Se o rascunho preso
     * é substituído por outro (outra aba) ou o servidor responde 409, a `generation` sobe e o que ainda não subiu é
     * abandonado, em vez de ir para outro envio.
     */
    const batch = useRef<{ generation: number; envioId: string | null }>({ generation: 0, envioId: submission?.id ?? null })
    /** Fotos ainda na fila (enviando ou esperando a vez). */
    const inFlight = useRef(0)
    const invalidateQueue = () => {
        batch.current = { generation: batch.current.generation + 1, envioId: null }
    }
    const currentId = submission?.id ?? null
    useEffect(() => {
        // Só outro rascunho invalida a fila. `null` na tela (descarte em outra aba ou leitura atrasada) não: se o rascunho
        // preso de fato sumiu, o próximo upload recebe 409 e a fila é invalidada ali.
        const bound = batch.current.envioId
        if (bound && currentId && bound !== currentId) invalidateQueue()
    }, [currentId])
    const addPhoto = useAddPantryPhoto()
    const openDraft = useOpenPantryDraft()
    const removePhoto = useRemovePantryPhoto()
    const read = useReadPantrySubmission()
    const cancel = useCancelPantrySubmission()

    const status = submission?.status ?? "rascunho"
    const processing = status === "processando" || read.isPending
    const unavailable = available === false
    const locked = processing || unavailable || cancel.isPending
    const uploading = pending.length > 0
    const photos = submission?.fotos ?? []
    const hasContent = texto.trim().length > 0 || photos.length > 0

    // Uma foto por requisição, em fila (mantém a ordem e respeita o limite de corpo do servidor).
    const upload = (files: File[], tipo: PantryPhotoKind) => {
        // Lote novo (fila vazia): prende ao envio mostrado AGORA, nunca a um rascunho de um lote anterior (que pode ter
        // sido descartado em outra aba). Com fotos ainda na fila, o lote continua preso ao rascunho dele.
        if (inFlight.current === 0) batch.current = { generation: batch.current.generation + 1, envioId: currentId }
        else if (!batch.current.envioId && currentId) batch.current = { ...batch.current, envioId: currentId }
        const startedIn = batch.current.generation
        if (!batch.current.envioId) {
            // Resolve o rascunho do lote uma única vez, antes das fotos.
            queue.current = queue.current.then(async () => {
                if (startedIn !== batch.current.generation || batch.current.envioId) return
                try {
                    const draft = await openDraft.mutateAsync()
                    if (startedIn === batch.current.generation && !batch.current.envioId) batch.current = { ...batch.current, envioId: draft.id }
                } catch {
                    // Sem id do rascunho (ex.: resposta perdida): o lote acaba aqui, com o aviso do hook.
                    if (startedIn === batch.current.generation) invalidateQueue()
                }
            })
        }
        for (const file of files) {
            const item: PendingUpload = { localId: crypto.randomUUID(), tipo, name: file.name, previewUrl: browserShows(file.type) ? URL.createObjectURL(file) : null }
            setPending((current) => [...current, item])
            inFlight.current += 1
            queue.current = queue.current.then(async () => {
                try {
                    if (startedIn !== batch.current.generation || !batch.current.envioId) return
                    await addPhoto.mutateAsync({ file, tipo, envioId: batch.current.envioId })
                } catch (error) {
                    // A mensagem já saiu no toast do hook. Só o 409 (rascunho descartado, substituído ou fora de edição)
                    // invalida a fila; falha pontual (ex.: 503 do Storage) perde só esta foto e as seguintes continuam.
                    if (startedIn === batch.current.generation && axios.isAxiosError(error) && error.response?.status === 409) invalidateQueue()
                } finally {
                    inFlight.current -= 1
                    setPending((current) => current.filter((row) => row.localId !== item.localId))
                    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
                }
            })
        }
    }

    const pickerItems = (tipo: PantryPhotoKind): PhotoPickerItem[] => [
        ...photos.filter((photo) => photo.tipo === tipo).map((photo) => ({ id: photo.id, name: photo.nome || "Foto", previewUrl: browserShows(photo.mediaType) ? withBasePath(`/api/despensa/envio/fotos/${photo.id}`) : null })),
        ...pending.filter((item) => item.tipo === tipo).map((item) => ({ id: item.localId, name: item.name, previewUrl: item.previewUrl, uploading: true })),
    ]

    const submit = () => {
        if (!hasContent) {
            toast.error(PANTRY_MESSAGES.emptySubmission)
            return
        }
        if (stale) return
        read.mutate({ texto, id: submission?.id ?? null, revisao: submission?.revisao ?? null })
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                    <Sparkles className="h-5 w-5" aria-hidden />
                    Adicionar à despensa
                </CardTitle>
                <CardDescription>Descreva o que comprou, fotografe as embalagens ou a nota fiscal — ou tudo junto. A IA lê e você confere antes de salvar.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
                {unavailable && (
                    <Alert variant="warning">
                        <AlertDescription>{PANTRY_MESSAGES.agentUnavailable}</AlertDescription>
                    </Alert>
                )}
                {processing && (
                    <div role="status" className="flex items-center gap-2 rounded-lg border bg-muted/40 p-4 text-sm">
                        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
                        Lendo o envio… isso pode levar alguns segundos.
                    </div>
                )}
                {!processing && status === "erro" && (
                    <Alert variant="destructive">
                        <AlertTitle>{PANTRY_MESSAGES.readFailed}</AlertTitle>
                        <AlertDescription className="mt-2">
                            <Button type="button" size="sm" variant="outline" disabled={locked || stale} onClick={submit}>
                                <RotateCw className="mr-2 h-3.5 w-3.5" aria-hidden />
                                Tentar novamente
                            </Button>
                        </AlertDescription>
                    </Alert>
                )}
                {!processing && status === "rascunho" && submission?.semItens && (
                    <Alert variant="warning">
                        <AlertDescription>{PANTRY_MESSAGES.noItems}</AlertDescription>
                    </Alert>
                )}

                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-texto`}>Texto</Label>
                    <Textarea id={`${id}-texto`} rows={3} maxLength={PANTRY_TEXT_MAX_LENGTH} value={texto} disabled={locked} placeholder='Ex.: "comprei 2 kg de arroz e uma dúzia de ovos" ou "comprei 3 destes"' onChange={(event) => setTexto(event.target.value)} />
                </div>
                <PhotoPicker
                    label="Nota fiscal"
                    description="Fonte de verdade para o nome e a quantidade de cada item."
                    mimeTypes={PANTRY_PHOTO_MIME_TYPES}
                    maxBytes={PANTRY_PHOTO_MAX_BYTES}
                    photos={pickerItems("nota")}
                    disabled={locked}
                    onAdd={(files) => upload(files, "nota")}
                    onRemove={(photoId) => removePhoto.mutate(photoId)}
                    onReject={(file, reason) => toast.error(rejectionMessage(file, reason))}
                />
                <PhotoPicker
                    label="Embalagens"
                    description="Frente, verso ou os dois. Completam marca, categorias, código de barras e informações nutricionais."
                    mimeTypes={PANTRY_PHOTO_MIME_TYPES}
                    maxBytes={PANTRY_PHOTO_MAX_BYTES}
                    photos={pickerItems("embalagem")}
                    disabled={locked}
                    onAdd={(files) => upload(files, "embalagem")}
                    onRemove={(photoId) => removePhoto.mutate(photoId)}
                    onReject={(file, reason) => toast.error(rejectionMessage(file, reason))}
                />
                {uploading && <p className="text-right text-xs text-muted-foreground">Aguarde as fotos terminarem de subir para ler ou descartar o envio.</p>}
                {stale && <p className="text-right text-xs text-muted-foreground">Atualize o envio para ler com IA.</p>}
                <div className="flex flex-wrap justify-end gap-2">
                    {submission && (
                        <Button type="button" variant="outline" disabled={locked || uploading} onClick={() => setConfirmDiscard(true)}>
                            Descartar envio
                        </Button>
                    )}
                    <Button type="button" disabled={locked || uploading || stale || !hasContent} onClick={submit}>
                        <Sparkles className="mr-2 h-4 w-4" aria-hidden />
                        Ler com IA
                    </Button>
                </div>
            </CardContent>
            <ConfirmDialog
                open={confirmDiscard}
                onOpenChange={setConfirmDiscard}
                title="Descartar o envio?"
                description="O texto e as fotos deste envio serão apagados."
                confirmLabel="Descartar"
                cancelLabel="Voltar"
                variant="destructive"
                pending={cancel.isPending}
                onConfirm={() => {
                    if (!submission || uploading) return
                    invalidateQueue()
                    cancel.mutate(
                        { id: submission.id, revisao: submission.revisao },
                        {
                            onSuccess: () => setTexto(""),
                            onSettled: () => setConfirmDiscard(false),
                        },
                    )
                }}
            />
        </Card>
    )
}
