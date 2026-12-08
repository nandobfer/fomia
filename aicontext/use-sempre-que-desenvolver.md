# Use Sempre Que Desenvolver

Regras gerais do FomIA. Leia antes de qualquer implementação.

| Situação | Arquivo |
| --- | --- |
| Por que algo foi feito de determinada forma | `use-diretrizes-do-projeto.md` |
| Docker, Compose, `.env`, porta ou deploy | `use-para-atualizar-containers-e-deploy.md` |
| Tema, marca, componentes e telas | `use-para-atualizar-tema-e-componentes-ui.md` |
| Módulo específico | `modules/*.md` |

## Princípios

- Comece com a menor implementação correta.
- Use o módulo da `@nandobfer/integracoes` sempre que ele existir na versão instalada, em vez de código próprio.
- Descreva e preserve o sistema existente antes de propor uma arquitetura ideal.
- Não esconda incerteza: use `TBD` em vez de inventar contratos.
- Mensagens ao usuário, erros acionáveis e estados vazios em pt-BR.

## Estrutura atual

```text
src/
  app/            # rotas: (app) autenticado, (auth) entrada, api/ handlers, page.tsx apresentação
  features/       # domínios: auth, landing, theme, integrations, roles, users, audit, legal, engramind, routines...
  lib/            # infraestrutura: db, logger, auth, permissions, pusher, theme, api, react-query
  components/     # UI genérica: ui, list, motion, feedback, form-page, wizard
  hooks/          # hooks genéricos
  auth.ts         # Auth.js
  proxy.ts        # proteção de rotas (antigo middleware)
  instrumentation.ts  # agendador interno das rotinas
__tests__/        # Vitest: components, features, lib, helpers
public/brand/     # logos e ícone de fábrica
```

`src/app` só roteia; regra fica em `src/features`; `src/lib` não depende de `features`; `src/components` não tem regra
de negócio.

## Linguagem e tipos

- TypeScript `strict`; sem `any` nem `@ts-ignore` sem justificativa.
- Tipos derivados de Zod (`z.infer`); um cast `as Tipo` não valida dados.
- `"use client"` só com interatividade.
- No cliente, o axios do projeto tem `baseURL: '/api'`: chame sem prefixar `/api`, sempre por hooks TanStack Query.
- O axios do projeto (`src/lib/api.ts`) não fixa `Content-Type`: objetos saem como JSON e uploads (fotos de embalagem
  e de nota fiscal, logos) vão como `FormData` direto. Nunca fixe `application/json` na instância: o axios converteria
  o `FormData` em JSON e o arquivo sumiria.

## Nomenclatura

- Componentes PascalCase, funções camelCase, constantes UPPER_SNAKE_CASE, arquivos e pastas kebab-case (componentes
  React em PascalCase, como no template).

## Erros e logs

- Rotas protegidas usam `withAuthRoute({ permission })`; nunca exponha stack trace.
- Logs estruturados com Pino (`src/lib/logger.ts`); nunca `console.log` em código de produção.
- Nunca registre segredos, cookies, tokens, payloads pessoais, imagens enviadas ou bodies externos integrais.
- Mutação relevante grava `recordAudit` (sem segredos).

## Segurança

- Trate todo input externo como não confiável, inclusive a saída de modelos de IA; valide em runtime com Zod.
- Segredos só no `.env` (não versionado) ou cifrados pela central de integrações; `.env.example` só com nomes e
  placeholders. `NEXT_PUBLIC_*` nunca contém segredo.

## Extensões comuns

- **Permissão nova**: `src/lib/permissions/catalog.ts` → guarda na API e na página → `requires` no item de `APP_NAV`
  (`src/features/layout/navigation.ts`).
- **Integração nova**: `defineIntegration` em `registry/definitions.ts`, adaptador em `registry/server.ts`, cliente em
  `registry/client.tsx`. Configuração só pela tela; segredos em campo privado (cifrado).
- **Rotina**: `registry/jobs.ts` e executor em `adapters/crons.server.ts`.
- **Agente de IA**: `defineAiAgent` + aba em `aiClientAdapters({ tabs })` (`docs/ia-provedores-e-agentes.md` da lib);
  memórias pelo agente do Engramind (`src/features/engramind/server/bootstrap.ts`).
- **Endpoint público por token**: rota em `/api/v1`, escopo em `PUBLIC_TOKEN_ROUTES` e a especificação em
  `src/features/public-api/openapi/spec.ts` no mesmo commit.
- **Tempo real**: evento só do servidor (`publishAppEvent`) depois de gravar e auditar; canal novo exige regra em
  `src/lib/pusher/channel-auth.ts`.
- **Seção nova na apresentação**: campo no schema + conteúdo de fábrica + aba no editor + id em `LANDING_SECTION_IDS`
  + componente em `LandingPage.tsx` (`modules/base.md`).

## Testes

- Runner: Vitest (`vitest.config.ts`), testes em `__tests__/` com o padrão `*.test.ts(x)`.
- Ambiente `node` por padrão; teste de UI declara `@vitest-environment happy-dom` no docblock.
- Teste comportamento e contratos públicos, não detalhes internos.
- Feature: caminho feliz + ao menos um caso de borda. Fix: teste de regressão que falharia antes da correção.
- Serviços externos (IA inclusive) e banco são sempre mockados; nunca rede real nem credencial real.
- Rode só os afetados: `npx vitest run <arquivos>` ou `npx vitest related --run <arquivos de src>`. Não rode a suíte
  completa nem build sem pedido explícito.

## Fluxo obrigatório

1. **Implementar** seguindo este guia e o módulo afetado.
2. **Documentar** em `aicontext/`: módulo afetado em `modules/` (crie e registre no `README.md` se for novo); guias
   de topo só se uma regra geral mudou.
3. **Testar** com Vitest conforme a seção "Testes".

## Checklist de encerramento

1. Inputs novos têm validação em runtime.
2. Erros e logs não vazam detalhes internos nem dados pessoais.
3. Testes foram adicionados (ou a ausência foi justificada) e os afetados passam.
4. `npx tsc --noEmit` e `pnpm lint` passam.
5. `aicontext/` foi atualizado se comportamento, contrato ou configuração mudou.
6. Variáveis novas constam no `.env.example` e em `use-diretrizes-do-projeto.md`.
7. Nenhum segredo ou valor real de ambiente foi versionado.
