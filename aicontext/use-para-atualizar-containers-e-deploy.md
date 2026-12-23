# Use Para Atualizar Containers e Deploy

## Estado

**Implementado**: Dockerfile multi-stage (Next standalone), Compose com o serviço `app` (produção) e `app-dev`
(perfil `dev`), override `docker-compose.deploy.yml` para o CI/CD e health check em `/api/health`.

## Dockerfile

- Estágios: `deps` → `dev` → `builder` → `runner`, sobre `node:22-alpine`; instalação com `--frozen-lockfile`.
- A imagem final leva só o standalone, `public/` e `.next/static`; roda como `nextjs` (uid 1001).
- Build args só para variáveis públicas (`NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_BASE_PATH`); o `MONGODB_URI` do build é
  um placeholder.
- `.env*`, `.git`, `__tests__`, caches e `worktrees` ficam fora do contexto (`.dockerignore`).
- Segredos de runtime vêm do `.env` via Compose, nunca de build args.
- `APP_BUILD_ID` (versão do service worker do app instalável, `modules/pwa.md`) é fixado no `next build`: o
  `SOURCE_COMMIT` quando existir no ambiente do build, senão o instante do build. Cada imagem nova muda o service
  worker, e o app instalado passa para a versão nova.
- `sharp` (ícones do app instalado e logos da página offline) é dependência direta com binário nativo para o Alpine;
  fica fora do bundle (`serverExternalPackages`) e `public/brand/*` é rastreado para as rotas que o leem.
- O app só instala no celular em HTTPS: prévias em `http://IP:porta` funcionam no navegador, sem instalar.

## Versão do Next e build

- `next` e `eslint-config-next` têm versão **exata** no `package.json`, sempre iguais. O Dependabot
  (`.github/dependabot.yml`) abre um Pull Request quando sai uma estável nova; o merge é manual.
- `pnpm build` usa Turbopack, como o `next dev`, e exige Next 16.5 ou mais novo (até a 16.4 a compilação consumia muito
  mais memória). Medição de 23/12/2026 no runner do GitHub: Turbopack ~42 s e 3,8 GB; Webpack ~84 s e 4,9 GB.
  Alternativa, se o Turbopack falhar: `next build --webpack`.
- `.github/workflows/ci.yml` roda tipos, lint, testes e o build da imagem em todo Pull Request. Não publica nada.

## Compose

- Projeto `fomia-${PORT}`, sem `container_name` no arquivo base (prévias não colidem com a produção).
- Porta publicada: `${PORT}:${PORT}`, padrão `4017`, registrada em `/home/used_ports` como `4017 -> fomia`.
- Redes externas: `mongodb-network`, `minio-network`, `soketi-network`, `gotenberg-network` e `engramind-network`.
  Elas precisam existir antes do `up`; o Compose não cria nem altera os serviços compartilhados.
- O serviço `app` também usa a rede externa `prometheus-network`. A porta interna `9464` fica fora de `ports` e do
  proxy público. O processo de prévia (`APP_PREVIEW=1`) não abre a porta. Ver `modules/observabilidade.md`.
- `restart: always`, limites de 2 CPU/4G (dev 3 CPU/6G) e `healthcheck` com `fetch` em `/api/health`.
- `docker-compose.deploy.yml` fixa `FOMIA_IMAGE` e `pull_policy: never`; `container_name` de produção, se necessário,
  entra só nele.

## Ambiente

- `.env.example` é o contrato versionado; `.env` é local (600) e está no `.gitignore`.
- No container, o Mongo é `mongodb:27017` (sem `directConnection`); fora do Docker, use `127.0.0.1:27017` com
  `&directConnection=true`.
- Banco dedicado `fomia`, usuário `fomia_app` (`readWrite` + `dbAdmin` só nele, `authSource=fomia`).
- Bucket `fomia` no MinIO com usuário `fomia` e política `fomia-rw`. As credenciais ficam comentadas no `.env` como
  referência e são cadastradas em `/integracoes` › Storage S3 (endpoint `http://minio:9000`, público
  `https://s3.nandoburgos.dev`, path style).
- Nunca reutilize banco, bucket ou credenciais de outro projeto.

## Comandos

```sh
docker compose config --quiet
docker compose --profile dev up app-dev --watch
docker compose up -d --build app
```

Build, `up` e deploy só com pedido explícito.

## Deploy

O Opex faz o deploy neste host. O GitHub Actions só valida (`ci.yml`); pipeline de deploy: TBD (usa `docker-compose.deploy.yml`).

## Validação

1. `docker compose config --quiet` e `FOMIA_IMAGE=teste:1 docker compose -f docker-compose.yml -f docker-compose.deploy.yml config --quiet`.
2. Subir o serviço (quando autorizado) e conferir `healthy` em `docker compose ps`.
3. `curl -fsS http://127.0.0.1:4017/api/health` responde `{"status":"ok","name":"fomia","version":"0.1.0"}`.
4. Confirmar que nenhum segredo aparece no contexto nem nas camadas da imagem.
