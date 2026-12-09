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
- As fotos ficam no Storage S3 e chegam à tela só por rota autenticada, com `Cache-Control: private, no-store` (o navegador nunca as reaproveita sem
  passar pela rota). O banco guarda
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
  - edita todos os campos e remove itens, inclusive as fotos de cada item: usar ou tirar qualquer foto de embalagem do
    envio e escolher a capa (a primeira);
  - mostra "Será somado a <nome> (<quantidade> <unidade>)" pela mesma `planMerge` do servidor, e "Não está na nota"
    para embalagens sem item na nota;
  - só salva com nome, quantidade maior que zero e unidade da lista; os itens incompletos ficam destacados;
  - "Cancelar" (com confirmação) apaga o envio e as fotos sem gravar nada.
- **Envio mostrado (aba antiga):** toda mudança sobe a `revisao` do envio. Ler (`{ texto, id, revisao }`; sem envio
  na tela, `id`/`revisao` nulos e só vale para um envio novo, criado por inserção: se a pessoa já tem um envio aberto,
  mesmo um rascunho vazio de outra aba, o índice único recusa e a resposta é 409, sem alterar o envio existente), salvar (`{ id, revisao, itens }`) e cancelar
  (`?id=&revisao=`) só valem sobre o envio e a revisão que a tela mostrou; outro envio ou outra revisão
  responde 409 `SUBMISSION_CHANGED` e a tela relê o estado.
- **Leitura por tentativa:** cada leitura grava um id de `tentativa`; só ela grava o resultado. Antes de chamar a IA,
  a leitura confere de novo a disponibilidade da corrente que vai executar (principal e reservas); indisponível, o
  envio vai para `erro` com "Tentar novamente", sem chamar o modelo. Uma leitura expirada
  que termina depois de uma nova tentativa é descartada.
- **Salvar:**
  - só aceita um subconjunto das propostas daquela conferência (chaves únicas; item não proposto: 400
    `REVIEW_ITEM_UNKNOWN`), com os campos editados;
  - copia antes as fotos de embalagem usadas para `despensa/<userId>/itens/<itemId>/<fotoId>-<tentativa>.<ext>`: a
    chave é exclusiva da tentativa de salvamento, então a limpeza de um salvamento concorrente que perdeu nunca apaga a
    foto gravada pelo vencedor;
  - numa **transação** do MongoDB (o banco é um replica set, `src/lib/db/transaction.ts`): soma cada item existente só
    sobre a `versao` que leu, cria os novos, apaga o envio e registra as fotos dele para exclusão. Falha no meio não
    grava nada (as cópias são descartadas), então tentar de novo não soma em dobro;
  - item alterado no meio (ex.: ajuste de quantidade confirmado): o plano é refeito sobre o estado atual (até 3 vezes;
    depois, 409 `PANTRY_CHANGED`);
  - audita `SALVAR_DESPENSA`.
- **Fotos durante o descarte:** a fila de fotos fica presa a um rascunho (o mostrado ao enfileirar ou, sem ele, o que
  `POST /api/despensa/envio` devolve antes do primeiro upload, uma única vez por lote) e todo upload leva esse
  `envioId`, nunca vazio. Se a abertura do rascunho falha, o lote inteiro é encerrado com aviso (o POST não se repete,
  porque poderia devolver o rascunho de outra aba). Cada lote novo (fila vazia) se prende ao envio mostrado naquele
  momento, nunca ao rascunho de um lote anterior. Durante um lote, só outro rascunho na tela (nunca `null`) invalida a
  fila;
- **Envio na memória da tela (`usePantry.ts`):** leituras (GET) e respostas de mutações seguem um contador de ordem.
  Uma resposta de mutação não sobrescreve uma leitura iniciada depois dela nem uma revisão mais nova do mesmo envio;
  uma leitura durante a qual a resposta de alguma mutação entrou no cache é aceita se confirma o que foi gravado (mesmo
  envio, revisão igual ou mais nova) e refeita antes de publicar se a ordem continua ambígua (ex.: o GET que ainda lê
  a conferência descartada não a restaura). Uma atualização em segundo plano que falha não desmonta o envio nem
  perde o texto digitado: a tela mostra "Não foi possível atualizar o envio…" com "Tentar novamente", e "Ler com IA" fica bloqueado ("Atualize o
  envio para ler com IA.") até a atualização voltar; a tela de erro
  só aparece quando o primeiro carregamento falha. Nenhuma consulta é cancelada, então a leitura
  disparada pelo fim da IA sempre abre a conferência; descartado, o servidor responde 409 em vez de criar outro. Se o
  rascunho é substituído (outra aba) ou o servidor responde 409, o que ainda não subiu é abandonado; uma falha pontual
  (ex.: 503 do Storage) perde só aquela foto, com aviso, e as seguintes continuam. "Descartar envio" e "Ler com IA" ficam bloqueados enquanto há fotos subindo,
  com o motivo na tela.
- **Exclusão de fotos (`pantry_storage_trash`):** cancelar, remover item, remover foto e salvar registram as chaves na
  mesma transação que tira a referência; elas saem do registro só quando o Storage confirma. Falha do Storage fica
  para a rotina diária.
- **Lista:**
  - ordem alfabética, com busca por trecho do nome (regex escapada) e filtro por uma ou mais categorias, comparadas
    sem acento nem caixa (`categoriasNormalizadas`): a opção "Grãos" acha também os itens gravados com "graos";
  - um item salvo só permite **ajustar a quantidade** (≥ 0, auditoria `AJUSTAR_QUANTIDADE_DESPENSA`, sobe a `versao`)
    e **remover**, com a confirmação "Remover <nome> da sua despensa?", apagando as fotos (auditoria
    `REMOVER_ITEM_DESPENSA`);
  - com quantidade 0, o item aparece como "Em falta".
- **Rotina diária `despensa-limpar-envios` (03:30):** descarta envios em `rascunho`, `conferencia` ou `erro` sem
  mudança há mais de 7 dias e apaga as fotos registradas para exclusão (inclusive as que o Storage recusou antes).

## Regras de soma (`planMerge`)

1. Mesmo produto quando:
   - o nome normalizado é igual, de qualquer marca; **ou**
   - o código de barras é igual, mesmo com nomes diferentes. O código igual tem prioridade sobre o nome.
2. Se os dois itens têm códigos de barras diferentes, nada soma: cria outro item.
3. Se só um tem código de barras, soma, e o resultado fica com o código.
4. g↔kg e ml↔L convertem para a unidade do item de destino, aplicando a razão entre os fatores (o passo intermediário
   não estoura: 1 kg + 1e306 kg é gravado). O ruído de ponto flutuante sai por 15 dígitos
   significativos (o limite de um double), nunca por casas decimais fixas: qualquer reposição positiva (0,0004 g num
   item em kg = 0,0000004 kg) continua positiva, e a soma (`addQuantity`) nunca grava menos do que o saldo anterior
   nem descarta um incremento representável (1.234.567,890123 kg + 0,001 g sobe). O arredondamento nunca transforma um
   valor finito em infinito, e uma soma que passa do maior número finito não é gravada (400 `QUANTITY_OVERFLOW`). A tela mostra até 3 casas e "< 0,001" abaixo disso. Unidades que não se convertem criam
   outro item com o mesmo nome.
5. Os dados do destino ficam. Só os campos vazios (marca, código, cada campo nutricional) são preenchidos. Categorias,
   linhas extras e fotos novas são acrescentadas.
6. Itens do mesmo envio são processados em ordem e somam entre si.

## Agente de Despensa

- Definição: `defineAiAgent`, id `agente-de-despensa`. Configuração em `ai_feature_settings` (chave `despensa`), no
  formato `aiAgentSettingsSchema`: ligado, provedor e modelo com reservas, temperatura, máximo de tokens e instruções
  extras.
- A aba "Agente de Despensa" fica no hub **Integrações › Agentes**. Ela usa `GET`/`PUT /api/despensa/agente` (com
  `integrations.view` e `integrations.edit`) e é montada com as peças de `@nandobfer/integracoes/ia/react`.
- **Provedores:** só os que geram texto (`isAiTextProviderId`). O JEV não aparece na aba, é recusado ao salvar e, se já
  estiver gravado, deixa o agente indisponível ("O provedor escolhido não gera texto…").
- **Modelos multimodais (D1):**
  - a lista esconde os modelos cujas `inputModalities` são conhecidas e não incluem imagem;
  - modelos sem modalidade informada aparecem, e ao escolher um deles a tela avisa "Não sabemos se este modelo lê
    imagens. Faça um envio com foto para conferir.";
  - não há teste com imagem;
  - o servidor confere também (`server/model-modalities.ts`): pelo catálogo da central (`listAiModels`, do subpath
    público `@nandobfer/integracoes/modules/*`), salvar recusa principal ou reserva que sabidamente não lê imagem
    (400 `MODEL_WITHOUT_IMAGE_INPUT`) e a disponibilidade confere a corrente inteira que a leitura executa (principal e
    reservas): uma configuração antiga com qualquer um deles sem imagem fica indisponível. Modalidade desconhecida passa;
    catálogo fora do ar não recusa nada.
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
| `GET`, `POST`, `DELETE` | `/api/despensa/envio` | Envio aberto (`null` sem envio); obter ou criar o rascunho da fila de fotos; cancelar (`?id=&revisao=`) |
| `POST` | `/api/despensa/envio/fotos` | Adicionar uma foto |
| `GET`, `DELETE` | `/api/despensa/envio/fotos/{fotoId}` | Ver, remover a foto do envio |
| `POST` | `/api/despensa/envio/ler` | Pedir a leitura do envio mostrado (`{ texto, id, revisao }`, 202; mudou: 409) |
| `POST` | `/api/despensa/envio/salvar` | Salvar a conferência (`{ id, revisao, itens }`) |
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
