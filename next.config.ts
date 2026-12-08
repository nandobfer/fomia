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
    },
    env: {
        APP_VERSION: pkg.version,
    },
    async redirects() {
        // Acesso direto pela raiz (`http://IP:porta/`) cai no subcaminho do app.
        return BASE_PATH ? [{ source: "/", destination: BASE_PATH, basePath: false, permanent: false }] : []
    },
}

export default nextConfig
