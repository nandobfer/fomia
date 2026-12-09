# Módulo: Minha despensa

## Estado

**Implementado** (FOM-1). Cada pessoa tem a própria lista de alimentos. Todo item novo entra por um **envio** lido
pelo **Agente de Despensa** e passa pela **Conferência**. Não há cadastro manual.

## Arquivos

- `src/app/(app)/minha-despensa/page.tsx`: a tela (`pantry.use`).
- `src/app/api/despensa/**`: rotas finas (tabela abaixo).
- `src/features/despensa/`:
  - `constants.ts`: unidades, formatos e limites, textos da tela;
  - `schemas.ts`: item da conferência, ajuste, resposta do agente e filtros;
  - `normalize.ts`: nome normalizado, código de barras e `escapeRegex` (a função única de escape da busca);
  - `units.ts`: conversão de unidades;
  - `merge.ts`: `planMerge`, as regras de soma;
  - `agent/`: definição do agente, prompt e leitura da resposta;
  - `server/`: configuração do agente, leitor, envio, itens, conferência de leituras paradas e rotina de limpeza;
  - `hooks/usePantry.ts` e `components/`: a tela e a aba do agente.
- `src/components/ui/photo-picker.tsx`: `PhotoPicker` genérico, com as opções **Galeria** e **Câmera**.
- `src/lib/db/models/PantryItem.ts` (`pantry_items`) e `PantrySubmission.ts` (`pantry_submissions`).
- `src/lib/db/models/AppMigration.ts` (`app_migrations`) e `src/lib/db/migrations/grant-pantry-permission.ts`.

## Acesso e privacidade

- A permissão `pantry.use` ("Despensa › Usar a minha despensa") guarda a página, o menu e todas as rotas.
- Ela entra em todos os perfis que já existiam, **uma única vez**: a migração `grant-pantry-permission` fica registrada
  em `app_migrations`, então uma retirada feita pelo administrador não é desfeita na próxima subida. O perfil Membro
  de fábrica já nasce com ela. Perfis criados depois recebem a marcação pelo administrador.
- Toda leitura e escrita filtra pela dona da sessão (`userId`). Item, envio ou foto de outra pessoa responde **404**,
  inclusive para o administrador.
- As fotos ficam no Storage S3 e chegam à tela só por rota autenticada, com `Cache-Control: private`. O banco guarda
  só as chaves, e o conteúdo das fotos não entra em logs.

## Item

| Campo | Regra |
| --- | --- |
| `nome` | Obrigatório. `nomeNormalizado` (sem acento nem caixa) serve à soma, à busca e à ordem alfabética |
| `quantidade` | Número com decimais. Maior que zero na conferência; depois de salvo pode ser 0 ("Em falta") |
| `unidade` | `unidade`, `g`, `kg`, `ml` ou `l` (exibida como "L") |
| `categorias` | Várias, texto livre, sem repetidas (comparadas sem acento nem caixa) |
| `marca`, `codigoBarras` | Opcionais. O código de barras é gravado só com dígitos e letras |
| `nutricional` | Porção (valor e unidade), kcal, carboidratos, açúcares totais e adicionados, proteínas, gorduras totais, saturadas e trans, fibra (g) e sódio (mg). Todos opcionais |
| `nutricionalExtra` | Linhas livres: nome, valor e unidade |
| `fotos` | Fotos de embalagem; a primeira (frente) é a miniatura |

## Envio → Conferência → Lista

- **Um envio aberto por pessoa** (índice único em `pantry_submissions.userId`), com os status `rascunho`,
  `processando`, `conferencia` e `erro`. Salvar ou cancelar apaga o envio.
- **Fotos:**
  - entram uma por requisição: `POST /api/despensa/envio/fotos`, em multipart, com os campos `foto` e `tipo` (`nota` ou
    `embalagem`);
  - formatos aceitos: JPG, PNG, WEBP e HEIC/HEIF;
  - até 10 MB por foto e sem limite de quantidade;
  - vão como vieram, sem conversão (decisão D2). HEIC só é lido pelos modelos que aceitam o formato; com os demais, a
    leitura falha;
  - chave no Storage: `despensa/<userId>/envios/<envioId>/<fotoId>.<ext>`;
  - o `proxy` do Next aceita até 11 MB por requisição (`experimental.proxyClientMaxBodySize`). Um proxy na frente do
    app (nginx) precisa permitir o mesmo.
- **Leitura:**
  - `POST /api/despensa/envio/ler` grava o texto, muda o status para `processando` e responde **202**;
  - o agente roda em `runAfterResponse` e publica `despensa-envio-atualizado` (`{ id, status }`) em
    `private-user-{id}`;
  - sem Pusher, a tela consulta a cada 3 s enquanto o status for `processando`.
- **Resultado da leitura:**
  - itens válidos: status `conferencia`;
  - nenhum item: volta a `rascunho` com `semItens`, e a tela mostra "Nenhum item identificado. Tente outra foto ou
    descreva o item.";
  - falha ou resposta fora do formato: status `erro`, e a tela mostra "Não foi possível ler o envio." com "Tentar
    novamente".
  - Em todos os casos o texto e as fotos são mantidos.
- **Leitura parada:** `processando` há mais de 15 min vira `erro`. Isso é conferido na leitura do envio, a cada subida
  do processo (migração `reconcile-pantry-submissions`) e na rotina diária.
- **Sem agente disponível:** o envio fica desabilitado com "O cadastro por IA ainda não foi configurado. Fale com o
  administrador.". A rota de leitura responde 409 `PANTRY_AGENT_UNAVAILABLE`.
- **Conferência:**
  - edita todos os campos e remove itens;
  - mostra "Será somado a <nome> (<quantidade> <unidade>)" pela mesma `planMerge` do servidor, e "Não está na nota"
    para embalagens sem item na nota;
  - só salva com nome, quantidade maior que zero e unidade da lista; os itens incompletos ficam destacados;
  - "Cancelar" (com confirmação) apaga o envio e as fotos sem gravar nada.
- **Salvar:**
  - aplica as regras de soma;
  - copia as fotos de embalagem usadas para `despensa/<userId>/itens/<itemId>/…`;
  - apaga a nota, as fotos não usadas e o envio;
  - audita `SALVAR_DESPENSA`.
- **Lista:**
  - ordem alfabética, com busca por trecho do nome (regex escapada) e filtro por uma ou mais categorias (`$in`);
  - um item salvo só permite **ajustar a quantidade** (≥ 0, auditoria `AJUSTAR_QUANTIDADE_DESPENSA`) e **remover**,
    com a confirmação "Remover <nome> da sua despensa?", apagando as fotos (auditoria `REMOVER_ITEM_DESPENSA`);
  - com quantidade 0, o item aparece como "Em falta".
- **Rotina diária `despensa-limpar-envios` (03:30):** descarta envios em `rascunho`, `conferencia` ou `erro` sem
  mudança há mais de 7 dias, junto com as fotos.

## Regras de soma (`planMerge`)

1. Mesmo produto quando:
   - o nome normalizado é igual, de qualquer marca; **ou**
   - o código de barras é igual, mesmo com nomes diferentes. O código igual tem prioridade sobre o nome.
2. Se os dois itens têm códigos de barras diferentes, nada soma: cria outro item.
3. Se só um tem código de barras, soma, e o resultado fica com o código.
4. g↔kg e ml↔L convertem para a unidade do item de destino, com arredondamento em 3 casas. Unidades que não se
   convertem criam outro item com o mesmo nome.
5. Os dados do destino ficam. Só os campos vazios (marca, código, cada campo nutricional) são preenchidos. Categorias,
   linhas extras e fotos novas são acrescentadas.
6. Itens do mesmo envio são processados em ordem e somam entre si.

## Agente de Despensa

- Definição: `defineAiAgent`, id `agente-de-despensa`. Configuração em `ai_feature_settings` (chave `despensa`), no
  formato `aiAgentSettingsSchema`: ligado, provedor e modelo com reservas, temperatura, máximo de tokens e instruções
  extras.
- A aba "Agente de Despensa" fica no hub **Integrações › Agentes**. Ela usa `GET`/`PUT /api/despensa/agente` (com
  `integrations.view` e `integrations.edit`) e é montada com as peças de `@nandobfer/integracoes/ia/react`.
- **Modelos multimodais (D1):**
  - a lista esconde os modelos cujas `inputModalities` são conhecidas e não incluem imagem;
  - modelos sem modalidade informada aparecem, e ao escolher um deles a tela avisa "Não sabemos se este modelo lê
    imagens. Faça um envio com foto para conferir.";
  - não há teste com imagem;
  - **Limite:** só o cliente filtra. O servidor não consegue barrar um modelo sem imagem enquanto a lib não exportar o
    catálogo de modelos.
- **Chamada ao modelo:**
  - `runModelChain(modelChainOf(principal, reservas))` + `streamAi`;
  - as fotos vão em `files`, na ordem em que estão rotuladas no prompt;
  - `endUser` é o id da pessoa normalizado (`pantryEndUser`);
  - o consumo vai para a origem `agente-de-despensa`.
- **Prompt (`agent/prompt.ts`):**
  - a nota fiscal é a fonte de verdade para nome e quantidade; as embalagens só completam os outros campos; o texto não
    muda o que veio da nota;
  - embalagem vira medida útil (2 × 5 kg = 10 kg); sem peso nem volume, a quantidade vai em "unidade";
  - nada é inventado;
  - entram as categorias e os nomes que a pessoa já usa (até 300 itens, os mais recentes).
- **Resposta:** JSON `{ itens }` validado por Zod e convertido em itens da conferência. Ids de foto que não são de
  embalagem deste envio são descartados. Qualquer desvio do formato conta como falha de leitura.
- O teste do hub "Agentes" (`aiAgentsTester`) confere a disponibilidade e o catálogo, sem gerar nada.

## Rotas

| Método | Caminho | Uso |
| --- | --- | --- |
| `GET` | `/api/despensa/itens?busca=&categorias=` | Lista da pessoa |
| `PATCH`, `DELETE` | `/api/despensa/itens/{id}` | Ajustar a quantidade (`{ quantidade ≥ 0 }`), remover |
| `GET` | `/api/despensa/itens/{id}/fotos/{fotoId}` | Foto do item |
| `GET` | `/api/despensa/categorias` | Categorias já usadas |
| `GET`, `DELETE` | `/api/despensa/envio` | Envio aberto (`null` sem envio), cancelar |
| `POST` | `/api/despensa/envio/fotos` | Adicionar uma foto |
| `GET`, `DELETE` | `/api/despensa/envio/fotos/{fotoId}` | Ver, remover a foto do envio |
| `POST` | `/api/despensa/envio/ler` | Pedir a leitura (`{ texto }`, 202) |
| `POST` | `/api/despensa/envio/salvar` | Salvar a conferência (`{ itens }`) |
| `GET` | `/api/despensa/agente/disponibilidade` | `{ disponivel }` para a tela |
| `GET`, `PUT` | `/api/despensa/agente` | Configuração do agente |

## Testes

- `__tests__/features/`:
  - `despensa-merge.test.ts`: regras de soma;
  - `despensa-rules.test.ts`: unidades, normalização, schemas e busca com `(`/`[`;
  - `despensa-agent.test.ts`: prompt, resposta e modalidade;
  - `despensa-reader.test.ts`: arquivos, `endUser`, reserva e formato;
  - `despensa-submissions.test.ts`: fotos, leitura, parada, cancelar e salvar;
  - `despensa-ownership.test.ts`: isolamento entre contas, 404, 403 e auditoria;
  - `despensa-permission.test.ts`: migração única e seed.
- `__tests__/components/`:
  - `photo-picker.test.tsx`;
  - `despensa-review.test.tsx`;
  - `despensa-screen.test.tsx`;
  - `pantry-agent-tab.test.tsx`.
- `__tests__/helpers/memory-model.ts` é um modelo Mongoose em memória para os testes de serviço.
