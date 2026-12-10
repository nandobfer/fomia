import type { NextConfig } from "next"
import pkg from "./package.json"
import { BASE_PATH } from "./src/lib/base-path"

// Versão do build para o service worker do app instalável (FOM-9): o commit, quando o build recebe `SOURCE_COMMIT`; senão,
// o instante do build. Cada deploy muda a URL `/sw.js?v=…`, e o app instalado passa para a versão nova.
const APP_BUILD_ID = (process.env.SOURCE_COMMIT || `b${Date.now().toString(36)}`).slice(0, 40)

const nextConfig: NextConfig = {
    // Subcaminho público (proxy com prefixo). Vazio na maioria dos projetos.
    basePath: BASE_PATH || undefined,
    output: "standalone",
    // Ícones do app instalado e logos da página offline (FOM-9) são gerados no servidor com o sharp (binário nativo).
    serverExternalPackages: ["sharp"],
    // Padrões de fábrica lidos do disco quando o Tema não tem envio.
    outputFileTracingIncludes: {
        "/api/tema/pwa-icon/[variant]": ["./public/brand/*"],
        "/offline.html": ["./public/brand/*"],
        // Lista dos arquivos da casca autenticada para a pré-carga do service worker (manifests de cliente do build).
        "/sw-shell.json": ["./.next/server/app/(app)/**/page_client-reference-manifest.js"],
    },
    experimental: {
        // `forbidden()` nas páginas sem a permissão do Perfix (`src/lib/auth/page.ts`, `src/app/forbidden.tsx`).
        authInterrupts: true,
        // Fotos da Minha despensa (até 10 MB cada, uma por requisição) passam pelo proxy: o padrão de 10 MB não cabe
        // uma foto no limite com o envelope do multipart.
        proxyClientMaxBodySize: "11mb",
    },
    env: {
        APP_VERSION: pkg.version,
        APP_BUILD_ID,
    },
    async headers() {
        // WASM e modelos do reconhecimento da câmera: o caminho leva a versão ou o hash, então o arquivo nunca muda.
        return [{ source: "/vendor/mediapipe/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }]
    },
    async redirects() {
        // Acesso direto pela raiz (`http://IP:porta/`) cai no subcaminho do app.
        return BASE_PATH ? [{ source: "/", destination: BASE_PATH, basePath: false, permanent: false }] : []
    },
}

export default nextConfig
