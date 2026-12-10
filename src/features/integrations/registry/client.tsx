"use client"

import type { ReactNode } from "react"
import { useRouter } from "next/navigation"
import { Focus, Refrigerator } from "lucide-react"
import { IntegrationsProvider, type IntegrationClientAdapter, type IntegrationsRealtimeClient } from "@nandobfer/integracoes/react"
import { authClient } from "@nandobfer/integracoes/auth/react"
import { cronsClient } from "@nandobfer/integracoes/crons/react"
import { engramindClient } from "@nandobfer/integracoes/engramind/react"
import { exaClient } from "@nandobfer/integracoes/exa/react"
import { aiClientAdapters } from "@nandobfer/integracoes/ia/react"
import { internalApiClient } from "@nandobfer/integracoes/internal-api/react"
import { landingClient } from "@nandobfer/integracoes/landing/react"
import { perfixClient } from "@nandobfer/integracoes/perfix/react"
import { temaClient } from "@nandobfer/integracoes/tema/react"
import { termosClient } from "@nandobfer/integracoes/termos/react"
import { Markdown } from "@/components/ui/markdown"
import { api } from "@/lib/api"
import { APP_NAME, APP_SLUG } from "@/lib/app"
import { withBasePath } from "@/lib/base-path"
import { acquireChannel, isPusherClientAvailable, releaseChannel } from "@/lib/pusher/client"
import { appChannel } from "@/lib/pusher/channel-names"
import { useRealtimeConnection } from "@/lib/pusher/useRealtimeConnection"
import { DEFAULT_PRIMARY, THEME_ASSET_INFO } from "@/lib/theme/assets"
import { AGENT_NAME } from "@/features/engramind/constants"
import { DEFAULT_LANDING_CONTENT } from "@/features/landing/content"
import { landingContentSchema, landingPublishSchema } from "@/features/landing/schemas"
import { LandingFields } from "@/features/landing/components/editor/LandingFields"
import { LandingPreview } from "@/features/landing/components/editor/LandingPreview"
import { ApiTokensCard } from "@/features/integrations/components/internal-api/ApiTokensCard"
import { CAMERA_VISION_LABEL, CAMERA_VISION_TAB_ID } from "@/features/despensa/camera-vision"
import { CameraVisionTab } from "@/features/despensa/components/CameraVisionTab"
import { PantryAgentTab } from "@/features/despensa/components/PantryAgentTab"
import { PANTRY_AGENT_ID, PANTRY_AGENT_LABEL } from "@/features/despensa/constants"
import { integrationsRegistry } from "./definitions"

/**
 * Partes de cliente das integrações do app (cards, abas e páginas dos módulos da biblioteca) e o provedor da central
 * montado no layout do app. Integração própria: `defineIntegrationClient` aqui.
 */

/** Recarrega o layout depois de salvar o tema (a cor e os arquivos vêm do servidor). */
function useThemeSaved() {
    const router = useRouter()
    return () => router.refresh()
}

function clientAdapters(onThemeSaved: () => void): readonly IntegrationClientAdapter[] {
    return [
        authClient(),
        perfixClient(),
        temaClient({ defaultPrimary: DEFAULT_PRIMARY, assets: THEME_ASSET_INFO, onSaved: onThemeSaved }),
        termosClient(),
        landingClient({ publishSchema: landingPublishSchema, contentSchema: landingContentSchema, defaultContent: DEFAULT_LANDING_CONTENT, Fields: LandingFields, Preview: LandingPreview }),
        internalApiClient({ cards: ApiTokensCard }),
        cronsClient(),
        ...aiClientAdapters({
            tabs: [
                { id: PANTRY_AGENT_ID, label: PANTRY_AGENT_LABEL, icon: Refrigerator, component: PantryAgentTab },
                { id: CAMERA_VISION_TAB_ID, label: CAMERA_VISION_LABEL, icon: Focus, component: CameraVisionTab },
            ],
        }),
        engramindClient({ app: APP_SLUG, appName: APP_NAME, storagePrefix: APP_SLUG, primaryAgentTokenLabel: `Token do ${AGENT_NAME}` }),
        exaClient(),
    ]
}

/** Pusher do app (contagem de referências por canal) para a central. */
const realtime: IntegrationsRealtimeClient = {
    isAvailable: isPusherClientAvailable,
    acquire: (channel) => acquireChannel(channel),
    release: releaseChannel,
    useConnectionState() {
        const state = useRealtimeConnection()
        return state === "disabled" ? "unavailable" : state
    },
}

const SLOTS = { renderMarkdown: (text: string) => <Markdown>{text}</Markdown> }

/** Provedor da central de integrações (montado no layout: páginas, menu e diálogos usam o mesmo registro). */
export function AppIntegrationsProvider({ children }: { children: ReactNode }) {
    const onThemeSaved = useThemeSaved()
    return (
        <IntegrationsProvider registry={integrationsRegistry} clients={clientAdapters(onThemeSaved)} api={api} apiBasePath={withBasePath("/api")} realtime={realtime} appChannel={appChannel()} slots={SLOTS}>
            {children}
        </IntegrationsProvider>
    )
}
