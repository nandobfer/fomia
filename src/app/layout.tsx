import type { Metadata, Viewport } from "next"
import { Inter } from "next/font/google"
import { cookies } from "next/headers"
import { resolveThemeMode, THEME_MODE_STORAGE_KEY, themeModeAttributes, themeModeScript } from "@nandobfer/integracoes/tema"
import "./globals.css"
import { cn } from "@/lib/utils"
import { APP_NAME } from "@/lib/app"
import { isProductionInstance } from "@/lib/instance"
import { UmamiNavigation } from "@/lib/observability/UmamiNavigation"
import { QueryProvider } from "@/lib/react-query/QueryProvider"
import { PusherConfigBridge } from "@/lib/pusher/PusherConfigBridge"
import { getPusherClientConfig } from "@/lib/pusher/public-config"
import { appBuildId, PWA_DESCRIPTION, PWA_NAME, pwaThemeColors, pwaVersionStamp, themeColorFor, themeIcons } from "@/lib/theme/pwa"
import { AppToaster } from "@/features/theme/components/AppToaster"
import { MotionProvider } from "@/components/motion/MotionProvider"
import { auth } from "@/auth"
import { AuthSessionProvider } from "@/features/auth/components/AuthSessionProvider"
import { AppIntegrationsProvider } from "@/features/integrations/registry/client"
import { themeStyles } from "@/features/theme/palette"
import { getThemeState } from "@/features/theme/server/state"
import { ServiceWorkerRegistrar } from "@/features/pwa/components/ServiceWorkerRegistrar"
import { ThemeColorSync } from "@/features/pwa/components/ThemeColorSync"
import { PwaInstallProvider } from "@/features/pwa/install/PwaInstallProvider"
import { earlyInstallPromptScript } from "@/features/pwa/install/detect"

const inter = Inter({ variable: "--font-sans", subsets: ["latin"] })

/**
 * Sempre renderizado por requisição: o layout lê o ambiente do servidor (sessão, tema e a config do Pusher no banco).
 * Estático, o `next build` — que roda no Docker SEM o `.env` — congelaria os valores do build.
 */
export const dynamic = "force-dynamic"

export async function generateMetadata(): Promise<Metadata> {
    const theme = await getThemeState()
    // Favicon e `apple-touch-icon` por metadata (sem `icon.*`/`apple-icon.*` em `src/app`, que teriam prioridade),
    // nas URLs versionadas pelo ícone e pela primária do Tema.
    const icons = themeIcons(theme)
    return {
        title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
        description: PWA_DESCRIPTION,
        referrer: "same-origin",
        applicationName: PWA_NAME,
        icons: { icon: icons.icon, apple: icons.apple },
        // App instalável no iOS (FOM-9): tela cheia, barra de status preta e o conteúdo começando abaixo dela.
        appleWebApp: { capable: true, title: PWA_NAME, statusBarStyle: "black" },
    }
}

/**
 * Viewport (FOM-9): `viewport-fit=cover` para o app instalado usar a tela toda (as margens do notch e da barra de gestos
 * ficam com `src/components/ui/safe-area.ts`) e a cor da barra do sistema igual ao fundo da tela no modo da pessoa.
 */
export async function generateViewport(): Promise<Viewport> {
    const [cookieStore, { primaria }] = await Promise.all([cookies(), getThemeState()])
    const mode = resolveThemeMode(cookieStore.get(THEME_MODE_STORAGE_KEY)?.value)
    return { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: themeColorFor(mode, primaria) }
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
    // Key e cluster/URL do Pusher vêm da integração (banco → .env), não do build; o espaço de nomes dos canais separa
    // esta instância das outras no mesmo Soketi. As cores saem da primária da integração Tema; o modo (Claro/Escuro) é
    // o desta pessoa, guardado num cookie, para a página já abrir certa.
    const [pusherConfig, session, theme, cookieStore] = await Promise.all([getPusherClientConfig(), auth(), getThemeState(), cookies()])
    const mode = resolveThemeMode(cookieStore.get(THEME_MODE_STORAGE_KEY)?.value)
    return (
        <html lang="pt-BR" {...themeModeAttributes(mode)} suppressHydrationWarning>
            <head>
                <script dangerouslySetInnerHTML={{ __html: themeModeScript() }} />
                <script dangerouslySetInnerHTML={{ __html: earlyInstallPromptScript() }} />
                <style data-tema dangerouslySetInnerHTML={{ __html: themeStyles(theme.primaria) }} />
            </head>
            <body className={cn("min-h-screen bg-background font-sans antialiased", inter.variable)}>
                <PusherConfigBridge config={pusherConfig} />
                {isProductionInstance() && <UmamiNavigation />}
                <ServiceWorkerRegistrar version={pwaVersionStamp(theme)} build={appBuildId()} />
                <ThemeColorSync colors={pwaThemeColors(theme.primaria)} />
                <AuthSessionProvider session={session}>
                    <QueryProvider>
                        <AppIntegrationsProvider>
                            <MotionProvider>
                                <PwaInstallProvider>
                                    {children}
                                    <AppToaster />
                                </PwaInstallProvider>
                            </MotionProvider>
                        </AppIntegrationsProvider>
                    </QueryProvider>
                </AuthSessionProvider>
            </body>
        </html>
    )
}
