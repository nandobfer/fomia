"use client"

import { useEffect, useId, useMemo } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Controller, useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import { getAiProvider, isAiTextProviderId, type AiModelDto, type AiProviderId } from "@nandobfer/integracoes/ia"
import { aiAgentSettingsSchema, type AiAgentSettings, type AiAgentSettingsDto } from "@nandobfer/integracoes/ia/agents"
import { AiProviderTabs, FallbackModelsField, ModelPickerField, TemperatureInput, VariantSelectField, useAiModels, useAiProviderStatuses, type AiHubTabProps } from "@nandobfer/integracoes/ia/react"
import { Collapse } from "@/components/motion/Collapse"
import { PresenceSwap } from "@/components/motion/PresenceSwap"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { api, apiErrorMessage, unwrapApi } from "@/lib/api"
import type { ApiResponse } from "@/lib/types/api"
import { PANTRY_AGENT, modelReadsImages } from "../agent/definition"
import { PANTRY_MESSAGES } from "../constants"
import { pantryKeys } from "../hooks/usePantry"

const SETTINGS_PATH = "/despensa/agente"
const settingsKey = [...pantryKeys.all, "configuracao"] as const

/** Modelos que podem ler imagem: some só quem sabidamente não lê; modalidade desconhecida continua (com aviso). */
export function imageCapableModels(models: readonly AiModelDto[] | undefined): AiModelDto[] | undefined {
    return models?.filter((model) => modelReadsImages(model.inputModalities) !== false)
}

function firstErrorMessage(errors: object): string | null {
    for (const value of Object.values(errors)) {
        if (!value || typeof value !== "object") continue
        if ("message" in value && typeof value.message === "string" && value.message) return value.message
        const nested = firstErrorMessage(value)
        if (nested) return nested
    }
    return null
}

/**
 * Aba "Agente de Despensa" do hub "Agentes": ligado, provedor e modelo (só os que leem imagem), reservas, amostragem e
 * instruções extras. Sem `<form>` próprio (a aba fica dentro do formulário do hub).
 */
export function PantryAgentTab({ onDirtyChange }: AiHubTabProps) {
    const ids = useId()
    const client = useQueryClient()
    const query = useQuery({ queryKey: settingsKey, queryFn: async () => unwrapApi((await api.get<ApiResponse<AiAgentSettingsDto>>(SETTINGS_PATH)).data) })
    // Só provedores que geram texto: o JEV (decisão estruturada) não lê envios.
    const { providers: allProviders } = useAiProviderStatuses()
    const providers = useMemo(() => allProviders.filter((item) => isAiTextProviderId(item.id)), [allProviders])
    const form = useForm<AiAgentSettings>({ resolver: zodResolver(aiAgentSettingsSchema), values: query.data?.settings })
    const dirty = form.formState.isDirty
    useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])

    const provider = (useWatch({ control: form.control, name: "provider" }) ?? null) as AiProviderId | null
    const modelId = useWatch({ control: form.control, name: "model" })
    const variantId = useWatch({ control: form.control, name: "variant" })
    const rawModels = useAiModels(provider)
    const models = useMemo(() => ({ ...rawModels, data: imageCapableModels(rawModels.data) }), [rawModels])
    const model = models.data?.find((item) => item.id === modelId)
    const def = provider ? getAiProvider(provider) : null
    const unknownModality = Boolean(model) && modelReadsImages(model?.inputModalities) === null

    const save = useMutation({
        mutationFn: async (values: AiAgentSettings) => unwrapApi((await api.put<ApiResponse<AiAgentSettingsDto>>(SETTINGS_PATH, values)).data),
        onSuccess: (data) => {
            client.setQueryData(settingsKey, data)
            void client.invalidateQueries({ queryKey: pantryKeys.availability })
            form.reset(data.settings)
            toast.success(`${PANTRY_AGENT.label}: configuração salva`)
        },
        onError: (error) => toast.error(apiErrorMessage(error, "Não foi possível salvar a configuração.")),
    })

    // Trocar o provedor limpa o que depende dele (modelo, variante, agente do OpenCode e reservas).
    const changeProvider = (next: string) => {
        if (next === form.getValues("provider")) return
        form.setValue("provider", next, { shouldDirty: true, shouldValidate: true })
        form.setValue("model", null, { shouldDirty: true, shouldValidate: true })
        form.setValue("variant", null, { shouldDirty: true })
        form.setValue("agent", null, { shouldDirty: true })
        form.setValue("fallbacks", [], { shouldDirty: true })
    }
    const submit = form.handleSubmit(
        (values) => save.mutate(values),
        (errors) => toast.error(firstErrorMessage(errors) ?? "Revise os campos destacados."),
    )

    const state = query.isLoading ? "carregando" : query.isError || !query.data ? "erro" : "pronto"
    return (
        <PresenceSwap swapKey={state}>
            {query.isLoading ? (
                <Skeleton className="h-96 w-full" />
            ) : query.isError || !query.data ? (
                <div className="flex flex-col items-start gap-2">
                    <p className="text-sm">Não foi possível carregar a configuração do {PANTRY_AGENT.label}.</p>
                    <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
                        Tentar novamente
                    </Button>
                </div>
            ) : (
                <div className="flex flex-col gap-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>{PANTRY_AGENT.label}</CardTitle>
                            <CardDescription>{PANTRY_AGENT.role}.</CardDescription>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-2">
                            <div className="flex items-center gap-2">
                                <Controller control={form.control} name="enabled" render={({ field }) => <Switch id={`${ids}-on`} checked={field.value} onCheckedChange={field.onChange} />} />
                                <Label htmlFor={`${ids}-on`}>Ligado</Label>
                            </div>
                            <p className={`text-xs ${query.data.disponivel ? "text-muted-foreground" : "text-warning"}`}>{query.data.disponivel ? "Pronto para ler os envios da Minha despensa." : query.data.motivo}</p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">Provedor e modelo</CardTitle>
                            <CardDescription>O agente lê fotos: só aparecem os modelos que leem imagem (ou dos quais o provedor não informa as entradas). Configure e teste os provedores em Provedores de IA.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-5">
                            <Field id={`${ids}-provider`} label="Provedor" error={form.formState.errors.provider?.message}>
                                <AiProviderTabs id={`${ids}-provider`} providers={providers} allowed={providers.map((item) => item.id)} value={provider} onChange={changeProvider} emptyText="Nenhum provedor conectado: configure e teste um provedor em Provedores de IA." />
                            </Field>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <ModelPickerField
                                    id={`${ids}-model`}
                                    provider={provider}
                                    models={models}
                                    modelId={modelId}
                                    error={form.formState.errors.model?.message}
                                    disabled={!provider}
                                    placeholder={provider ? "Escolha o modelo" : "Escolha o provedor primeiro"}
                                    onPick={(item) => {
                                        form.setValue("model", item.id, { shouldDirty: true, shouldValidate: true })
                                        form.setValue("variant", null, { shouldDirty: true })
                                    }}
                                />
                                {def && model && model.variants.length > 0 && (
                                    <Controller control={form.control} name="variant" render={({ field }) => <VariantSelectField id={`${ids}-variant`} label={def.variantLabel} variants={model.variants} value={field.value ?? null} onChange={field.onChange} />} />
                                )}
                            </div>
                            <Collapse show={unknownModality}>
                                <Alert variant="warning">
                                    <AlertDescription>{PANTRY_MESSAGES.unknownModality}</AlertDescription>
                                </Alert>
                            </Collapse>
                            {provider && (
                                <Controller
                                    control={form.control}
                                    name="fallbacks"
                                    render={({ field }) => <FallbackModelsField id={`${ids}-fallbacks`} value={field.value ?? []} onChange={(next) => form.setValue("fallbacks", next, { shouldDirty: true, shouldValidate: true })} models={models} primary={{ model: modelId || null, variant: variantId ?? null }} />}
                                />
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>Geração</CardTitle>
                            <CardDescription>As regras de leitura (nota fiscal como fonte de verdade, conversão de embalagens, nada inventado) e o formato da resposta são acrescentados sozinhos.</CardDescription>
                        </CardHeader>
                        <CardContent className="grid gap-4 sm:grid-cols-2">
                            <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`${ids}-temp`}>Temperatura</Label>
                                <Controller control={form.control} name="temperature" render={({ field }) => <TemperatureInput id={`${ids}-temp`} value={field.value} onChange={field.onChange} />} />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <Label htmlFor={`${ids}-max`}>Máximo de tokens na resposta</Label>
                                <Controller
                                    control={form.control}
                                    name="maxOutputTokens"
                                    render={({ field }) => (
                                        <Input id={`${ids}-max`} type="number" min={256} max={64000} placeholder="Padrão do modelo" value={field.value ?? ""} aria-invalid={Boolean(form.formState.errors.maxOutputTokens)} onChange={(event) => field.onChange(event.target.value ? Number(event.target.value) : null)} />
                                    )}
                                />
                                <Collapse show={Boolean(form.formState.errors.maxOutputTokens)}>
                                    <p className="text-xs text-destructive">{form.formState.errors.maxOutputTokens?.message}</p>
                                </Collapse>
                            </div>
                            <div className="flex flex-col gap-1.5 sm:col-span-2">
                                <Label htmlFor={`${ids}-inst`}>Instruções extras</Label>
                                <Textarea id={`${ids}-inst`} rows={6} maxLength={4000} placeholder="Ex.: use categorias no plural; prefira nomes curtos." aria-invalid={Boolean(form.formState.errors.instrucoes)} {...form.register("instrucoes")} />
                                <Collapse show={Boolean(form.formState.errors.instrucoes)}>
                                    <p className="text-xs text-destructive">{form.formState.errors.instrucoes?.message}</p>
                                </Collapse>
                            </div>
                        </CardContent>
                    </Card>

                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" disabled={!dirty || save.isPending} onClick={() => form.reset(query.data.settings)}>
                            Desfazer
                        </Button>
                        <Button type="button" disabled={!dirty || save.isPending} onClick={() => void submit()}>
                            Salvar
                        </Button>
                    </div>
                </div>
            )}
        </PresenceSwap>
    )
}
