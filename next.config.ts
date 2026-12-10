import type { NextConfig } from "next"
import pkg from "./package.json"
import { BASE_PATH } from "./src/lib/base-path"

const nextConfig: NextConfig = {
    // Subcaminho público (proxy com prefixo). Vazio na maioria dos projetos.
    basePath: BASE_PATH || undefined,
    output: "standalone",
    experimental: {
        // `forbidden()` nas páginas sem a permissão do Perfix (`src/lib/auth/page.ts`, `src/app/forbidden.tsx`).
        authInterrupts: true,
        // Fotos da Minha despensa (até 10 MB cada, uma por requisição) passam pelo proxy: o padrão de 10 MB não cabe
        // uma foto no limite com o envelope do multipart.
        proxyClientMaxBodySize: "11mb",
    },
    env: {
        APP_VERSION: pkg.version,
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
