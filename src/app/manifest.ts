import type { MetadataRoute } from "next"
import { buildManifest } from "@/lib/theme/pwa"
import { getThemeState } from "@/features/theme/server/state"

// Lido a cada pedido: trocar o ícone ou a cor na integração Tema muda o app instalado sem deploy (FOM-9).
export const dynamic = "force-dynamic"

/**
 * `/manifest.webmanifest` — o FomIA instalável no celular. Abre no início do app (`/inicio`): com sessão, a área
 * logada; sem sessão, o proxy leva à entrada. O Next insere o `<link rel="manifest">` (com o `basePath`) sozinho.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
    return buildManifest(await getThemeState())
}
