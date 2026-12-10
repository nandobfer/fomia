# Diretrizes do Projeto

## Objetivo

O FomIA é um app web em que cada pessoa mantém a própria despensa e pede a um agente de IA receitas feitas sob medida
para ela. O foco é decidir o que cozinhar com o que já existe em casa, sem desperdício. Não é rede social, marketplace
nem loja: o app não vende ingredientes.

## Estado implementado

```text
Navegador -> Next.js (porta 4017) -> MongoDB compartilhado (banco fomia)
                                   -> MinIO (bucket fomia), Soketi, Gotenberg, Engramind, provedores de IA
                                      (configurados em /integracoes)
```

A aplicação expõe `/` (apresentação), `/sign-in`, `/sign-up`, `/inicio`, `/integracoes/**`,
`/administracao/{usuarios,perfis,auditoria}`, `/termos`, `/privacidade` e `GET /api/health`, vindos do template
(`modules/base.md`), e a **Minha despensa** em `/minha-despensa` com o Agente de Despensa, que lê texto, fotos de
embalagem e nota fiscal (`modules/despensa.md`). Ainda não há agente de receitas.

## Produto planejado

**Implementado:** a **Despensa** (`modules/despensa.md`). Todo item entra por um envio à IA (texto, foto de
embalagem e foto de nota fiscal, juntos ou separados) seguido da conferência. Não há cadastro por formulário.

**Planejado** (descrito pelo dono no bootstrap; ainda sem código). Cada item vira um módulo em `modules/` quando for
implementado.

- **Geração de receita**: a pessoa informa:
  - para quantas pessoas;
  - opções como "vegetariano", "sem glúten", "saudável" (lista final TBD);
  - um controle deslizante entre "só o que tenho na despensa" (um extremo) e "posso adquirir todos os ingredientes"
    (outro extremo).
- **Resultado**: o agente devolve a receita com a lista de ingredientes (indicando o que já está na despensa e o que
  precisa comprar) e o passo a passo.

Regras já decididas para quando forem implementados:

- O agente usa o hub de IA da central (`defineAiAgent`); nenhum provedor é chamado com chave própria.
- Toda proposta da IA (item lido de foto, receita) passa por schema Zod antes de gravar ou exibir como dado.
- Itens lidos de foto ou nota são revisados pela pessoa antes de entrar na despensa.
- Fotos enviadas vão para o Storage S3 (bucket `fomia`), nunca para o banco nem para os logs.
- Despensa e receitas são privadas de cada conta.

## Stack

| Camada | Escolha | Versão |
| --- | --- | --- |
| Linguagem | TypeScript (strict) | 5.9 |
| Framework | Next.js (App Router, standalone) + React | 16.4.5 / 19.2 |
| Banco | MongoDB compartilhado + Mongoose | 8.2 / 9 |
| Autenticação | Auth.js (`next-auth`), sessão JWT | 5.0.0-beta.32 |
| Integrações | `@nandobfer/integracoes` + `@nandobfer/perfix` | v0.27.3 |
| IA | AI SDK (provedores pelo hub da central) | 7 |
| Validação | Zod | 4 |
| UI | Tailwind + Shadcn/Radix (+ `tw-animate-css`) + Framer Motion | 4 / — (1.4) / 12 |
| Leitura de código de barras | `BarcodeDetector` nativo, com o ponyfill `barcode-detector` (ZXing-C++ em WASM, MIT; `.wasm` servido pelo app) | 3.2.5 |
| Logs | Pino | 10 |
| Testes | Vitest + Testing Library + happy-dom | 5 |
| Gerenciador | pnpm | 11.8.0 (lockfile versionado) |

Não adicione uma biblioteca que duplique a função de outra já adotada.

## Arquitetura de pastas

`src/app` só roteia e mantém handlers finos; regra de negócio fica em `src/features/<feature>` (`components/`,
`hooks/`, `server/`, `schemas/`); `src/lib` é infraestrutura e não depende de `features`; `src/components` é UI
genérica sem regra de negócio.

## Configuração

| Variável | Default | Finalidade |
| --- | --- | --- |
| `PORT` | `4017` | Porta HTTP (a mesma dentro e fora do container) |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:4017` | URL pública do app |
| `NEXT_PUBLIC_BASE_PATH` | vazio | Subcaminho atrás de proxy; entra no build |
| `APP_SERVICE_NAME` | `fomia` | Nome do serviço nos logs |
| `LOG_LEVEL` | `info` | Nível do Pino |
| `AUTH_SECRET` | obrigatória | Assinatura da sessão do Auth.js |
| `MONGODB_URI` | obrigatória | Conexão com o banco `fomia` |
| `INTEGRATIONS_ENCRYPTION_KEY` | obrigatória | Chave do cofre das integrações (32 bytes em base64) |
| `APP_PREVIEW` | vazio | `1` desliga o agendador interno numa prévia |

Serviços externos não entram no `.env`: configure-os em `/integracoes`. Variável nova entra no `.env.example` e nesta
tabela no mesmo commit.

O `proxy` do Next aceita até 11 MB por requisição (`experimental.proxyClientMaxBodySize` em `next.config.ts`) por causa
das fotos da despensa (até 10 MB cada, uma por requisição). Um proxy na frente do app (nginx) precisa de
`client_max_body_size` igual ou maior.

## Decisões

- App Next.js único, sem monorepo: o template já entrega front e API.
- Central `@nandobfer/integracoes` com todos os módulos do template (Tema, Landing, Termos, Perfix, IA, Engramind,
  Pusher, SMTP, Storage S3, Gotenberg, Crons, API interna): pedido do dono.
- Primária de fábrica laranja `#ea580c`, provisória; o dono troca pela integração Tema.
- Sem filas nem Redis: rotinas rodam no agendador interno.
- Serviços compartilhados do host; o projeto só ganhou usuário/banco no Mongo e bucket/usuário no MinIO.

## Pendências

- Lista final de opções de restrição/preferência das receitas: TBD.
- `@nandobfer/integracoes`: informar `inputModalities` de todos os provedores (hoje só OpenCode Go e Command Code), para
  o Agente de Despensa barrar no servidor também os modelos de Gemini, OpenAI, Anthropic, Gateway e customizados que
  não leem imagem (sem a informação, eles passam com o aviso de modalidade desconhecida).
- Domínio público e TLS: TBD.
- Pipeline do GitHub Actions: TBD.
