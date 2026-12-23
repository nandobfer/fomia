# AGENTS.md

Guia normativo para qualquer IA que trabalhe neste repositório.

O **FomIA** é um app web que gera receitas com inteligência artificial a partir da despensa de cada pessoa. É um app
Next.js único, com página de apresentação pública, contas com login, permissões por perfil e a central de integrações
`@nandobfer/integracoes`. Mantenha este guia curto: detalhes técnicos e de domínio pertencem a `aicontext/`.

## 1. Ordem obrigatória de leitura

Antes de implementar, leia nesta ordem:

1. `aicontext/README.md`
2. `aicontext/use-sempre-que-desenvolver.md`
3. `aicontext/use-diretrizes-do-projeto.md` quando houver decisão técnica ou arquitetural envolvida
4. O guia específico da tarefa:
   - Módulos: `aicontext/modules/*.md`
   - UI, tema e marca: `aicontext/use-para-atualizar-tema-e-componentes-ui.md`
   - Docker, `.env`, porta e deploy: `aicontext/use-para-atualizar-containers-e-deploy.md`

Quando um arquivo obrigatório ainda não existir, registre a lacuna antes de implementar. Não invente uma regra
silenciosamente.

## 2. Estado atual

Apresentação em `/`, `GET /api/health`, contas, permissões (Perfix), termos, tema, landing e central de integrações
vindos do template. **Implementado:** a Minha despensa (`/minha-despensa`), com o Agente de Despensa que lê texto, fotos
de embalagem e nota fiscal (`aicontext/modules/despensa.md`), e as Receitas (`/receitas`), com o Agente Chef que monta e
ajusta receitas a partir da despensa (`aicontext/modules/receitas.md`). Preserve nos documentos
a distinção entre `Implementado`, `Planejado` e `TBD`; não descreva estrutura planejada como código existente.

## 3. Regras não negociáveis

- TypeScript `strict`; sem `any` nem `@ts-ignore` sem justificativa.
- Mantenha separação de responsabilidades:
  - `src/app`: rotas, páginas e route handlers finos
  - `src/features`: regras de negócio e fluxos
  - `src/lib`: infraestrutura (banco, logger, Pusher, permissões, tema)
  - `src/components`: UI genérica
- Use o módulo da `@nandobfer/integracoes` em vez de código próprio sempre que ele existir na versão instalada.
- Configuração de serviços externos (IA, Storage, SMTP, Pusher, Engramind...) só pela tela `/integracoes`, nunca pelo
  `.env`.
- Toda API protegida usa `withAuthRoute({ permission })` e toda página restrita usa `requirePagePermission`.
- Dados de despensa e receitas pertencem a uma pessoa: toda leitura e escrita filtra pelo dono da sessão.
- Segredos nunca entram no Git, na imagem, em build args, no bundle do cliente, em logs ou na auditoria.
- Mensagens para usuário, erros acionáveis e estados vazios devem estar em pt-BR.
- Mutações relevantes preservam auditoria (`recordAudit`) e logging estruturado (Pino).
- A seção 6 é a stack adotada. Novas bibliotecas podem entrar quando necessárias, mas não adicione uma que duplique a
  função de outra já adotada.
- Nunca execute comandos de build (`pnpm build`, `next build`, `docker build`, `docker compose up --build`) sem
  solicitação explícita do usuário. Valide com `npx tsc --noEmit`, `pnpm lint` e testes focados.
- **Nunca execute a suíte completa de testes sem solicitação explícita do usuário.** Rode só os testes do código
  afetado, selecionados por arquivo ou caso.
- Não use filas, Redis nem workers dedicados; trabalho periódico roda no agendador interno (`src/instrumentation.ts`).
- pnpm exclusivo; scripts avulsos com `npx tsx`. O `package.json` só tem os scripts padrão.
- **Toda tarefa de desenvolvimento segue o fluxo obrigatório da seção 5**: implementar → documentar em `aicontext/` →
  cobrir com testes. Não encerre com testes ou documentação pendentes sem justificativa explícita.

## 4. Padrões operacionais

### APIs

- Rotas em `src/app/api`, payloads validados com Zod.
- Handlers finos: regra em `src/features/<feature>/server`, persistência nos modelos Mongoose de `src/lib/db`.
- Endpoint público por token entra em `/api/v1`, com escopo em `PUBLIC_TOKEN_ROUTES` e a especificação OpenAPI
  atualizada no mesmo commit.

### UI e frontend

- Tailwind 4 + Shadcn/Radix; cores só por tokens do Tema, nunca hex nem `hsl(var(--x))`. Confira toda tela nos modos
  Claro e Escuro.
- Toda tela trata loading (skeleton), vazio, erro (com tentar novamente) e confirmação em ações críticas.
- Dados no cliente por hooks TanStack Query sobre o axios do projeto (`baseURL: '/api'`, chamado sem prefixar `/api`).
- Framer Motion para transições, respeitando `prefers-reduced-motion`; `"use client"` só com interatividade.
- Logos sempre por `ThemeLogo`; nunca redigite o nome no lugar do logo.

### IA

- Agente de IA novo entra por `defineAiAgent` da lib, com aba em `aiClientAdapters({ tabs })` e provedores escolhidos
  no hub "Provedores de IA". Nunca chame um provedor de IA direto com chave própria.
- Saída de IA que vira dado (item da despensa, receita) é validada com Zod antes de gravar.

### Tempo real

- Eventos só do servidor (`publishAppEvent`), depois de gravar e auditar; canais privados com payload mínimo. Canal
  novo exige regra em `src/lib/pusher/channel-auth.ts`.

### Banco e integrações

- MongoDB exclusivo `fomia`, com o usuário `fomia_app` limitado a ele. Bucket exclusivo `fomia` no MinIO. Nunca use
  banco, bucket ou credenciais de outro projeto.

### Git e Pull Requests

- Pull Requests entram na `main` por **merge commit** (`gh pr merge --merge`); não use squash nem rebase.
- Não altere a versão a cada commit.

## 5. Fluxo obrigatório: implementar → documentar → testar

### Step 1 — Implementação

1. Classifique a mudança como **feature** ou **fix**.
2. Explore o código e leia o contexto pertinente em `aicontext/` antes de escrever código.
3. Implemente seguindo os padrões do projeto.
4. Registre quais arquivos/módulos foram tocados.

### Step 2 — Documentação em `aicontext/`

1. Infira o(s) módulo(s) pelos arquivos modificados.
2. Atualize o arquivo do módulo em `aicontext/modules/`, respeitando a estrutura existente:
   - **Feature nova**: nova entrada com comportamento, entradas, saídas e regras.
   - **Fix que muda comportamento documentado**: descreva o funcionamento correto.
   - **Fix interno sem mudança observável**: não altere a doc.
   - **Módulo sem doc**: crie `aicontext/modules/<modulo>.md` e registre no `aicontext/README.md`.

### Step 3 — Testes (Vitest)

1. Siga o padrão dos testes existentes em `__tests__/`.
2. Feature: caminho feliz + ao menos um caso de borda. Fix: teste de regressão.
3. Rode só os testes afetados (`npx vitest run <arquivos>` ou `npx vitest related --run <arquivos de src>`).

## 6. Stack adotada

- Framework: Next.js 16 (versão exata no `package.json`; App Router, `output: "standalone"`) + React 19.2
- Linguagem: TypeScript 5.9 (strict)
- Banco: MongoDB 8.2 compartilhado + Mongoose 9
- Autenticação: Auth.js (`next-auth` 5.0.0-beta.32), sessão JWT
- Integrações e permissões: `@nandobfer/integracoes` v0.27.3, `@nandobfer/perfix`
- IA: AI SDK 7 (provedores pelo hub da central)
- UI: Tailwind 4, Shadcn/Radix (entradas/saídas por `tw-animate-css`), Framer Motion 12, sonner, lucide-react, date-fns
- Dados no cliente: TanStack Query 5 + axios
- Formulários e validação: react-hook-form 7 + Zod 4
- Tempo real: pusher + pusher-js (Soketi)
- Testes: Vitest 5 + Testing Library + happy-dom
- Logging: Pino 10
- Build e execução: scripts do `package.json` (`dev`, `build`, `start`, `lint`, `test`); Docker (`Dockerfile` +
  `docker-compose.yml`)

## 7. Padrão de testes

- Escreva testes em `__tests__/` (`components`, `features`, `lib`).
- Foque em comportamento e regra de negócio, não em detalhes de implementação.
- Chamadas a serviços externos (S3, SMTP, Pusher, IA, Engramind) e o banco são sempre mockados; nenhum teste usa
  rede, banco real ou credencial real.
- Teste de UI declara `@vitest-environment happy-dom`; sem `jest-dom`; `maxWorkers: "100%"`; `isolate: false` é
  proibido.
- Comandos permitidos:
  - `npx vitest run <arquivos criados/alterados>`
  - `npx vitest related --run <arquivos de src alterados>`
  - `npx vitest run --changed`

## 8. Ambiente local, Docker e git worktree

- Copie `.env.example` para `.env` e preencha. Gere `AUTH_SECRET` e `INTEGRATIONS_ENCRYPTION_KEY` com
  `openssl rand -base64 32`.
- O `.env` é escrito para o **Docker rootless** desta máquina: o Mongo é o container `mongodb` (rede
  `mongodb-network`); MinIO (`minio-network`), Soketi (`soketi-network`), Gotenberg (`gotenberg-network`) e Engramind
  (`engramind-network`) são alcançados pelo nome do container. Para rodar fora do Docker, troque o host do Mongo por
  `127.0.0.1` e acrescente `&directConnection=true`.
- Porta: `4017` (reservada em `/home/used_ports`), publicada pelo Compose a partir de `PORT`.
- Desenvolvimento: `docker compose --profile dev up app-dev --watch`. Produção: `docker compose up -d app`.
- Ao criar um `git worktree`: copie o `.env` do repositório principal; **nunca** crie symlink do `node_modules`
  (rode `pnpm install` no worktree).

## 9. Checklist mínimo antes de encerrar

1. Li o contexto certo em `aicontext/`.
2. Mantive tipos, validação, permissões, auditoria e logging quando aplicável.
3. Segredos ficaram fora do código, da imagem e do cliente.
4. Segui o fluxo obrigatório (implementar → documentar → testar).
5. Escrevi testes cobrindo a mudança (ou justifiquei por que não) e rodei só os afetados; a suíte completa e o build
   só se o usuário pediu.
6. Telas novas usam só tokens do Tema e foram conferidas nos modos Claro e Escuro.
7. Dados de despensa e receitas ficam restritos ao dono da sessão.
