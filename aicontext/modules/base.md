# Módulo: Base

## Estado

**Implementado** no bootstrap (vindo do template Next.js com a central de integrações): apresentação, health check,
contas, permissões, termos, tema, landing, central de integrações, API interna, rotinas e Engramind. Os módulos de
negócio ficam em `modules/despensa.md` e `modules/receitas.md`.

## Arquivos

- `src/app/api/health/route.ts`: health check.
- `src/app/page.tsx` + `src/features/landing/`: página de apresentação; conteúdo de fábrica em
  `src/features/landing/content.ts`.
- `src/lib/app.ts`: identidade do app (`APP_NAME` "FomIA", `APP_SLUG` `fomia`, descrição e repositório).
- `src/proxy.ts`: proteção de rotas; rotas públicas em `PUBLIC_ROUTE_PATTERNS`.
- `src/auth.ts`: Auth.js (e-mail+senha e Google, ligados na integração Autenticação).
- `src/lib/permissions/catalog.ts`: catálogo de permissões do Perfix.
- `src/lib/logger.ts`: logger Pino.
- `src/lib/db/`: conexão Mongoose e modelos.
- `src/instrumentation.ts`: agendador interno das rotinas.

## Rotas

| Método | Caminho | Uso |
| --- | --- | --- |
| `GET` | `/` | Página de apresentação (pública) |
| `GET` | `/sign-in`, `/sign-up` | Entrada e cadastro |
| `GET` | `/inicio` | Início do app autenticado |
| `GET` | `/integracoes/**` | Central de integrações |
| `GET` | `/administracao/{usuarios,perfis,auditoria}` | Administração |
| `GET` | `/termos`, `/privacidade` | Documentos legais públicos |
| `GET` | `/api/health` | Saúde do processo |
| `GET` | `/api/openapi.json`, `/api/docs` | Especificação e documentação da API interna |
| `GET` | `/manifest.webmanifest`, `/sw.js`, `/offline.html`, `/sw-shell.json`, `/api/tema/pwa-icon/{variante}` | App instalável, públicas (`modules/pwa.md`) |

## Health check

- Resposta: `200 { "status": "ok", "name": "fomia", "version": "<versão do package.json>" }`.
- Verifica somente o processo; nunca consulta banco nem serviços externos. Usado pelo `healthcheck` do Compose.

## Página de apresentação

- Topo, início, recursos, como funciona, convite final e rodapé. O conteúdo de fábrica descreve o FomIA (despensa,
  receitas com IA, preferências); vale enquanto nenhuma versão for publicada na integração Landing Page.
- Textos, ordem e visibilidade das seções são editados na central e publicados em versões imutáveis
  (`landing_versions`).
- O topo tem "Instalar app" quando o navegador pode instalar (`modules/pwa.md`).

## Casca do app

- O logo (menu lateral e cabeçalho do celular) leva à página de apresentação (`/`), decisão do dono na FOM-9 (antes ia
  para `/inicio`). "Voltar ao início" (não encontrada, sem acesso) e o destino depois da entrada continuam em `/inicio`.
- O menu do usuário tem "Instalar app" quando o navegador pode instalar.

## Contas e acesso

- A primeira conta criada vira **Administrador** (perfil com `*`). Depois, o cadastro só abre com perfil padrão
  (Integrações › Perfix) **e** termos publicados.
- Aceite da versão vigente dos termos é obrigatório; sem ele, as APIs respondem 403 `TERMS_ACCEPTANCE_REQUIRED`.
- "Sair" encerra todas as sessões da conta (`sessionVersion`).

## Configuração e startup

- `MONGODB_URI`, `AUTH_SECRET` e `INTEGRATIONS_ENCRYPTION_KEY` são obrigatórias (`use-diretrizes-do-projeto.md`).
- Serviços externos (Pusher, Storage, SMTP, Gotenberg, IA, Engramind, Google) são configurados em `/integracoes` e
  ficam cifrados no banco.
- `APP_PREVIEW=1` desliga o agendador interno.

## Primeiro acesso

1. `/sign-up`: criar a primeira conta (Administrador).
2. `/integracoes`: Pusher (Soketi), Storage S3 (MinIO, bucket `fomia`), SMTP, Gotenberg, Autenticação, provedores de
   IA e Engramind (token `kind: app` do app `fomia`) → "Configuração automática".
3. Publicar os termos e escolher o perfil padrão no Perfix.
4. Revisar e publicar a Landing Page.

## Regras

- O health check nunca chama serviços externos.
- Rota pública nova entra em `PUBLIC_ROUTE_PATTERNS` de forma explícita.
- Os agentes de IA do app são o **Agente de Despensa** (`modules/despensa.md`) e o **Agente Chef**
  (`modules/receitas.md`), os dois no hub "Agentes" e no teste dele.
- Concessão de permissão que só pode acontecer uma vez usa uma migração registrada em `app_migrations`
  (`AppMigration`), para não desfazer a retirada feita depois pelo administrador.

## Testes

- `__tests__/`: 50 testes das amarrações do template (registro de integrações, autorização da central, proxy,
  canais do Pusher, contas, menu, paleta, logos e upload do tema, cliente HTTP, landing, tela de entrada e página de
  apresentação).
