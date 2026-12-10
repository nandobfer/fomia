# Módulo: App instalável (PWA)

## Estado

**Implementado** (FOM-9). O FomIA pode ser instalado no celular sem loja:

- **Android (Chrome)**: "Instalar app" (menu do navegador ou o item do próprio app) gera o WebAPK;
- **iOS (Safari)**: "Adicionar à Tela de Início".

O app abre em tela cheia, sem barra de endereço, com o ícone e as cores do Tema, e cada deploy atualiza o app
instalado. Segue o padrão do Zaturno (ZC-49), que, como o FomIA, usa a integração Tema derivada da primária. Do Opex
(OPE-196) vem o tratamento do subcaminho público (`NEXT_PUBLIC_BASE_PATH`).

## Peças

| Peça | Onde | O que faz |
|---|---|---|
| Identidade e cores | `src/lib/theme/pwa.ts` (puro) | Nome "FomIA", descrição, variantes de ícone, URL versionada do ícone, cores, marca de versão e `buildManifest`. Toda URL passa por `withBasePath`. |
| Manifest | `src/app/manifest.ts` → `/manifest.webmanifest` | `force-dynamic`, lido do Tema a cada pedido. `id` = `${BASE}/` (fixo), `start_url` = `${BASE}/inicio`, `scope` = `${BASE}/`, `display: standalone`, `lang: pt-BR`, sem `orientation` (livre), `categories: food, lifestyle` e três ícones (192 e 512 `any`, 512 `maskable`). O Next insere o `<link rel="manifest">` (com o `basePath`). |
| Ícones | `GET /api/tema/pwa-icon/{192\|512\|maskable-512\|apple-180}` (`renderPwaIcon`, `src/features/theme/server/pwa-icon.ts`) | PNG gerado pelo `sharp` do ícone do Tema (SVG/PNG/WEBP/JPG) ou, sem envio, de `public/brand/icone.svg`, a fonte única de todas as variantes de fábrica: o maskable de fábrica sai do mesmo SVG com o fundo (primeiro `<rect>`) sem arredondamento (`squareBackground`). Maskable: o ícone ocupa 80% do lado e a borda é continuada até o canto (`extend: copy`); transparência vira a cor do manifest. `?v=` = versão do envio (ou `fabrica-<build>`) + hash da primária: trocar o ícone ou só a cor muda a URL. Com `?v=`, cache de um ano. Enviado ilegível (Storage fora do ar) → o de fábrica com `warn`, **`no-store`** e sem guardar na memória: a mesma URL entrega o enviado assim que ele voltar. Gerado uma vez por (tema, variante) no processo (`render-memo.ts`). |
| Cores | `src/lib/theme/pwa.ts` | Manifest (`theme_color`, `background_color` = splash): o fundo (`elevation-surface`) do modo **Escuro**, o padrão do app. `<meta name="theme-color">` (`generateViewport` do layout raiz): o fundo do modo da pessoa (cookie `tema-modo`), a mesma cor do cabeçalho do celular e da faixa do notch. `ThemeColorSync` atualiza a cor na troca Claro/Escuro. |
| iOS | `generateMetadata` do layout raiz | `appleWebApp` (`capable`, título "FomIA", `statusBarStyle: "black"`: barra preta e conteúdo abaixo dela) e o `apple-touch-icon` (variante `apple-180`, versionada). Não há `icon.*` nem `apple-icon.*` em `src/app`: teriam prioridade sobre a metadata e congelariam o ícone. |
| Service worker | `src/app/sw.js/route.ts` + `src/features/pwa/service-worker-source.ts` | Ver "Service worker". Registrado por `ServiceWorkerRegistrar` (layout raiz) só em produção e com suporte, na URL estável `${BASE}/sw.js`, `scope: ${BASE}/`, `updateViaCache: "none"`. Fora de produção, remove o `/sw.js` que tenha sobrado (não atrapalha o `next dev`). |
| Página offline | `src/app/offline.html/route.ts` + `src/features/pwa/offline-page.ts` | HTML autossuficiente em pt-BR ("Você está sem conexão", "Assim que a internet voltar, o FomIA continua de onde você parou.", "Tentar novamente", recarga automática no evento `online`), sem nenhum asset de rede. Cores do Tema nos dois modos, no modo da pessoa (`themeModeScript`, mesmo `localStorage`). Logos embutidos como data URI (`loadThemeLogoImages`): SVG vai como SVG (o de fábrica tem o nome em `<text>`, desenhado pelas fontes do navegador), os demais como PNG; sem logo, o nome em texto. |
| Convite à instalação | `src/features/pwa/install/` | Ver "Instalar app". |
| Áreas seguras | `src/components/ui/safe-area.ts` | `viewport-fit=cover` + `env(safe-area-inset-*)` onde a tela encosta na borda (guia de UI, "App instalável e áreas seguras"). |

## Service worker

- **Nunca guarda página, API, sessão nem dado.** A despensa é dado da pessoa e em tempo real (Pusher, TanStack Query):
  com a rede de volta, nada vem de cache velho.
- `install`: guarda `${BASE}/offline.html?v=<versão>` (`cache: "reload"`), pré-carrega a casca e chama `skipWaiting`.
  Pré-carga, de três fontes e sem uma esperar a outra (os arquivos de cada fonte são gravados assim que ela chega, sem
  repetir URL):
  - o HTML das páginas públicas `SHELL_PAGES` (`/` e `/sign-in`, sem cookie);
  - o HTML das páginas da área logada `AUTHENTICATED_SHELL_PAGES` (`/inicio`, o `start_url`, e `/minha-despensa`,
    com a sessão da pessoa; sem sessão o proxy leva à entrada);
  - a lista pública `GET /sw-shell.json` (`src/features/pwa/server/shell-assets.ts`): os `static/{chunks,css,media}`
    dos manifests de cliente do build (`.next/server/app/(app)/{inicio,minha-despensa}/page_client-reference-manifest.js`),
    com o layout e a página da área logada — cobre a casca autenticada mesmo instalando antes de entrar. Sem build
    (dev) ou com manifest ilegível, a lista vem vazia.

  Só os `/_next/static/*` e `/brand/*` citados (CSS, JS, fontes, marca) vão para o cache da versão; o HTML, a sessão e
  os dados nunca são guardados. Assim a primeira abertura com sessão depois de instalar (logado ou não) ou de
  atualizar já tem a casca autenticada no cache. A pré-carga tem prazo (`PRECACHE_TIMEOUT_MS`, 15 s): vencido, as transferências pendentes (inclusive a leitura
  dos corpos) são abortadas e o worker assume com a página offline e o que já foi salvo. Sem rede na pré-carga, a
  instalação segue e a casca entra no cache conforme for usada.
- `activate`: apaga os caches `fomia-offline-*` de outra versão (não mexe em caches alheios), chama `clients.claim` e
  avisa as abas abertas do build que assumiu (`postMessage` `fomia-sw-activated`).
- `fetch`:
  - navegação GET: rede primeiro; se a rede falhar, a página offline guardada; a resposta da rede nunca é gravada;
  - arquivos públicos da casca (como no Opex): `${BASE}/_next/static/*` (JS, CSS e as fontes do `next/font`, com hash
    no nome) e `${BASE}/brand/*` vêm do cache primeiro, e o que chega da rede com sucesso é guardado no cache da versão
    (a gravação fica presa ao evento por `waitUntil`; falha de escrita não derruba a resposta da rede);
    os ícones `${BASE}/api/tema/pwa-icon/*` também, mas só a resposta `immutable` (o substituto `no-store`, não). Com a
    rede instável depois de usar o app, a casca abre com o que já foi carregado;
  - todo o resto passa direto: `/api/*` (dados, arquivos do Tema), Auth.js, RSC, envios de foto, Pusher, outras origens
    e o que não é GET.
- **Versão** = `pwaVersionStamp`: `APP_BUILD_ID` (`next.config.ts`: `SOURCE_COMMIT` ou o instante do build) + hash da
  primária e das versões dos arquivos do Tema, calculada pela rota a cada pedido (URL estável). A rota `/sw.js`
  responde `no-cache, no-store, must-revalidate`; build fora de `/^[\w.-]{1,80}$/` vira `dev`.
- **Atualização**: o navegador confere `/sw.js` nas navegações; o registrador também chama `registration.update()` ao
  voltar ao app (`visibilitychange`, como no Opex) e quando a versão do Tema muda (tempo real do Tema). Script
  diferente → o service worker novo assume na hora e refaz a página offline. A próxima navegação ou abertura já usa a
  versão nova, sem recarga forçada.
- **App suspenso e reaberto** (revisão da FOM-9, ajuste à decisão D4 do plano, que não previa botão): se um build
  novo assume com uma aba aberta de build anterior, aparece o aviso "Nova versão do FomIA disponível." com
  **Atualizar** (recarga só pela pessoa, sem perder o que estiver digitando). Troca só no Tema (mesmo build) não avisa.

## Sem conexão nas ações

- Navegação sem rede: a página offline.
- Ação sem rede (salvar, enviar foto, ajustar quantidade...): `apiErrorMessage` (`src/lib/api.ts`) reconhece o erro do
  axios sem resposta (e não cancelado) e devolve "Sem conexão com a internet. Confira sua rede e tente de novo."
  (`navigator.onLine === false`) ou "Não foi possível falar com o FomIA. Confira sua internet e tente de novo."; a
  busca do escaneador usa o mesmo `networkErrorMessage`. Erro com resposta da API continua com a mensagem dela.
- As mutações usam `networkMode: "always"` (`createAppQueryClient`, `src/lib/react-query/QueryProvider.tsx`): sem rede
  a escrita roda e falha na hora com o aviso, em vez de ficar pausada sem aviso (modo `online` do TanStack) e ser gravada
  sozinha quando a rede voltar. As consultas continuam no modo padrão.
- Escaneador: com o aparelho offline, o código lido mostra o aviso de conexão e a câmera continua lendo, sem abrir o
  "buscando"; a busca por código também usa `networkMode: "always"`.
- O `RealtimeStatusBanner` continua avisando quando o tempo real cai.

## Instalar app

Decisão do dono (FOM-9): item "Instalar app" no menu do usuário (`SidebarFooter`, recolhido e na gaveta) e no topo da
landing (desktop e menu do celular), **sem banner**.

- `install-store.ts` (lido por `useSyncExternalStore`) guarda o `beforeinstallprompt` (com `preventDefault`; o que
  chega antes da hidratação fica em `window.__fomiaInstallPrompt`, pelo script do `<head>`), ouve o `appinstalled` e o
  `display-mode: standalone`.
- `installMode` (`detect.ts`, puro): `installed` (standalone, `navigator.standalone` ou instalado nesta visita) →
  `prompt` (há pedido guardado) → `ios` (iPhone/iPad, inclusive o iPad que se apresenta como Mac) → `none`.
- O item só aparece em `prompt` e `ios`. Em `prompt`, abre o pedido do navegador; o evento é usado uma vez. Em `ios`,
  abre o painel "Instalar o FomIA no iPhone" (Compartilhar → Adicionar à Tela de Início → Adicionar), que fica no
  `PwaInstallProvider` (layout raiz) para sobreviver ao menu que fecha ao tocar.
- Firefox e Safari do Mac não oferecem instalação: o item não aparece.

## Acesso sem sessão

- `/manifest.webmanifest`, `/sw.js`, `/offline.html` e `/sw-shell.json` (exatos) estão em `PUBLIC_ROUTE_PATTERNS` (`src/proxy.ts`). O
  `matcher` do proxy não exclui pela extensão, ao contrário do Zaturno. Os ícones ficam no padrão já público
  `/api/tema/(.*)`.
- `start_url` `/inicio`: com sessão, o início do app; sem sessão, o proxy leva a `/sign-in`.

## Requisitos e limites

- **HTTPS obrigatório**: só instala em contexto seguro (domínio com HTTPS ou `localhost`). Prévias em `http://IP:porta`
  não instalam.
- Sem rede no primeiro acesso, antes de o service worker ser instalado, não há página offline.
- iOS: o app instalado tem cookies separados do Safari (é preciso entrar uma vez dentro do app); sem
  `apple-touch-startup-image`, a splash do iOS é simples.
- `sharp` é dependência direta (`~0.35.6`, a mesma do `next`) e fica fora do bundle (`serverExternalPackages`);
  `public/brand/*` é rastreado para a rota dos ícones e para `/offline.html` (`outputFileTracingIncludes`).
- Fora de escopo: notificações push, uso offline com dados (cache de API, fila de mutações), APK e lojas.

## Validação manual pendente

Exige build de produção e HTTPS (domínio publicado); ainda não feita:

- DevTools › Application › Manifest sem erros de instalabilidade (a categoria PWA saiu do Lighthouse 12; é o
  substituto do critério "Lighthouse sem erros de instalação");
- Android: instalar, ícone maskable sem corte, splash no fundo do Escuro, abre sem barra de URL;
- iPhone: "Adicionar à Tela de Início" com o `apple-touch-icon` e tela cheia;
- notch e barra de gestos na casca, na despensa, no escaneador, na câmera, na entrada, nos termos e na landing;
- sem rede: a página offline; com a rede de volta, a recarga sozinha;
- depois de um deploy, o app instalado abre a versão nova;
- trocar o ícone ou a primária no Tema e conferir o ícone novo (aba anônima ou cache limpo);
- "Instalar app" no menu e na landing (Android e iPhone) e o logo da casca levando à landing.

## Testes

`__tests__/lib/pwa.test.ts` (módulo puro e manifest com e sem subcaminho), `__tests__/features/pwa-service-worker.test.ts`
(executa o service worker num `self` simulado), `__tests__/features/pwa-shell-assets.test.ts` (lista do build), `__tests__/features/pwa-routes.test.ts` (manifest, `/sw.js`,
`/offline.html` e ícones com o `sharp` real), `__tests__/features/root-layout-pwa.test.ts` (viewport, `appleWebApp` e
`apple-touch-icon`), `__tests__/components/pwa.test.tsx` (registro, cor da barra, "Instalar app", logo da casca e áreas
seguras), `__tests__/components/offline-actions.test.tsx` (mutação sem rede com o QueryClient real), o caso sem
internet de `__tests__/components/despensa-scanner.test.tsx`, `__tests__/lib/middleware.test.ts` (rotas do PWA sem sessão) e `__tests__/lib/api.test.ts` (mensagens de
conexão).
