# FomIA

Receitas geradas por inteligência artificial a partir da sua despensa.

> **Estado:** bootstrap. Estão no ar a página de apresentação, as contas, as permissões, os termos, o tema e a central
> de integrações. A despensa e o gerador de receitas ainda serão implementados.

## A ideia

- **Despensa**: cada pessoa cadastra os itens que tem em casa, por formulário, pela foto da embalagem ou pela foto da
  nota fiscal (a IA interpreta e cadastra).
- **Receitas**: na hora de gerar, a pessoa informa para quantas pessoas, marca opções como "vegetariano", "sem glúten"
  e "saudável" e ajusta num controle deslizante entre "só o que tenho na despensa" e "posso comprar todos os
  ingredientes".
- **Resultado**: o agente devolve a receita com a lista de ingredientes e o passo a passo.

## Rodando

Requisitos: Docker rootless com as redes compartilhadas (`mongodb-network`, `minio-network`, `soketi-network`,
`gotenberg-network`, `engramind-network`) e pnpm.

```sh
cp .env.example .env    # preencha; segredos com: openssl rand -base64 32
docker compose --profile dev up app-dev --watch   # desenvolvimento
docker compose up -d app                          # produção
```

O app escuta na porta `4017`. Saúde: `GET /api/health`.

## Primeiro acesso

1. Abra `/sign-up` e crie a primeira conta: ela vira **Administrador**.
2. Em `/integracoes`, configure Pusher (Soketi), Storage S3 (MinIO, bucket `fomia`; o Tema precisa dele para os
   arquivos), SMTP, Gotenberg, Autenticação (Google opcional; retorno `/api/auth/callback/google`), os provedores de IA
   e o Engramind (URL, URL pública do app e token `kind: app` do app `fomia`) → "Configuração automática".
3. Termos: publique a primeira versão. Perfix: escolha o perfil padrão (ex.: Membro) para abrir o cadastro.
4. Landing Page: revise os textos e publique a primeira versão (sem publicação, vale o conteúdo de fábrica).
5. Tema: troque a cor primária e os logos quando quiser (a de fábrica é o laranja `#ea580c`).

## Desenvolvimento

Leia o `AGENTS.md` e o `aicontext/` antes de mudar o código. Validação: `npx tsc --noEmit`, `pnpm lint` e
`npx vitest run <arquivos>`.
