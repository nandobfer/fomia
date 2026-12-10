"use client"

import { useEffect, useId } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Controller, useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import { AiProviderTabs, type AiHubTabProps } from "@nandobfer/integracoes/ia/react"
import { usePermissions } from "@nandobfer/perfix/react"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field } from "@/components/ui/field"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { api, apiErrorMessage, unwrapApi } from "@/lib/api"
import { CAMERA_VISION_MODEL_IDS, CAMERA_VISION_MODELS, MEDIAPIPE_WASM_BYTES, megabytes, type CameraVisionModelId } from "@/lib/camera-vision/models"
import type { ApiResponse } from "@/lib/types/api"
import { CAMERA_VISION_LABEL, cameraVisionSettingsSchema, type CameraVisionSettings, type CameraVisionSettingsDto } from "../camera-vision"
import { cameraVisionKeys } from "../hooks/useCameraVisionSettings"

const SETTINGS_PATH = "/despensa/camera/configuracao"

/** Opções de modelo no visual da escolha de provedor: nome, tamanho do download (WASM + modelo) e a nota. */
const MODEL_OPTIONS = CAMERA_VISION_MODEL_IDS.map((id) => {
    const model = CAMERA_VISION_MODELS[id]
    return { value: id, label: `${model.label} · ${megabytes(MEDIAPIPE_WASM_BYTES + model.bytes)}`, tooltip: model.note }
})

/**
 * Aba "Câmera da foto" do hub "Agentes": liga o reconhecimento do produto e da nota na câmera da foto e escolhe o
 * modelo. Roda no aparelho de quem fotografa (nada é enviado antes da foto), sem provedor de IA. Sem `<form>` próprio.
 */
export function CameraVisionTab({ onDirtyChange }: AiHubTabProps) {
    const ids = useId()
    const client = useQueryClient()
    // A página abre com `integrations.view`; só `integrations.edit` grava (o PUT também confere).
    const canEdit = usePermissions().can("integrations.edit")
    const query = useQuery({ queryKey: cameraVisionKeys.settings, queryFn: async () => unwrapApi((await api.get<ApiResponse<CameraVisionSettingsDto>>(SETTINGS_PATH)).data) })
    const form = useForm<CameraVisionSettings>({ resolver: zodResolver(cameraVisionSettingsSchema), values: query.data?.settings })
    const dirty = form.formState.isDirty
    useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
    const modelId = useWatch({ control: form.control, name: "model" }) as CameraVisionModelId | undefined
    const enabled = useWatch({ control: form.control, name: "enabled" })

    const save = useMutation({
        mutationFn: async (values: CameraVisionSettings) => unwrapApi((await api.put<ApiResponse<CameraVisionSettingsDto>>(SETTINGS_PATH, values)).data),
        onSuccess: (data) => {
            client.setQueryData(cameraVisionKeys.settings, data)
            void client.invalidateQueries({ queryKey: cameraVisionKeys.all, exact: true })
            form.reset(data.settings)
            toast.success(`${CAMERA_VISION_LABEL}: configuração salva`)
        },
        onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível salvar a configuração.")),
    })
    const submit = form.handleSubmit(
        (values) => save.mutate(values),
        (errors) => toast.error(errors.model?.message ?? "Revise os campos destacados."),
    )

    const state = query.isLoading ? "carregando" : query.isError || !query.data ? "erro" : "pronto"
    return (
        <PresenceSwap swapKey={state}>
            {query.isLoading ? (
                <Skeleton className="h-72 w-full" />
            ) : query.isError || !query.data ? (
                <div className="flex flex-col items-start gap-2">
                    <p className="text-sm">Não foi possível carregar a configuração da {CAMERA_VISION_LABEL}.</p>
                    <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
                        Tentar novamente
                    </Button>
                </div>
            ) : (
                <div className="flex flex-col gap-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>{CAMERA_VISION_LABEL}</CardTitle>
                            <CardDescription>Reconhece na câmera da Minha despensa o produto ou a nota fiscal sob a mira, destaca, tira a foto sozinha e salva só o objeto. Roda no aparelho de quem fotografa: nada é enviado antes da foto.</CardDescription>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-2">
                            <div className="flex items-center gap-2">
                                <Controller control={form.control} name="enabled" render={({ field }) => <Switch id={`${ids}-on`} checked={field.value} disabled={!canEdit} onCheckedChange={field.onChange} />} />
                                <Label htmlFor={`${ids}-on`}>Ligado</Label>
                            </div>
                            <p className="text-xs text-muted-foreground">{enabled ? "A câmera reconhece e fotografa sozinha; o botão de tirar foto continua disponível." : "Desligado: a câmera só tira a foto pelo botão, com a área visível da tela."}</p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">Modelo de reconhecimento</CardTitle>
                            <CardDescription>Baixado pelo aparelho na primeira vez que a câmera abre e guardado em cache. Se não carregar, a câmera funciona sem reconhecimento.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <Field id={`${ids}-model`} label="Modelo" error={form.formState.errors.model?.message}>
                                <AiProviderTabs
                                    id={`${ids}-model`}
                                    providers={[]}
                                    allowed={[]}
                                    extraOptions={MODEL_OPTIONS}
                                    value={modelId ?? null}
                                    disabled={!enabled || !canEdit}
                                    onChange={(next) => form.setValue("model", next as CameraVisionModelId, { shouldDirty: true, shouldValidate: true })}
                                />
                            </Field>
                            {modelId && <p className="text-xs text-muted-foreground">{CAMERA_VISION_MODELS[modelId].note}</p>}
                        </CardContent>
                    </Card>

                    {canEdit ? (
                        <div className="flex justify-end gap-2">
                            <Button type="button" variant="outline" disabled={!dirty || save.isPending} onClick={() => form.reset(query.data.settings)}>
                                Desfazer
                            </Button>
                            <Button type="button" disabled={!dirty || save.isPending} onClick={() => void submit()}>
                                Salvar
                            </Button>
                        </div>
                    ) : (
                        <p className="text-sm text-muted-foreground" data-testid="camera-vision-readonly">
                            Somente leitura: alterar esta configuração exige a permissão de editar integrações.
                        </p>
                    )}
                </div>
            )}
        </PresenceSwap>
    )
}
