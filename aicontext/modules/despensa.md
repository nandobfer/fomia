# Módulo: Minha despensa

## Estado

**Implementado** (FOM-1; tela redesenhada mobile first no FOM-2). Cada pessoa tem a própria lista de alimentos. Todo
item novo entra por um **envio** lido pelo **Agente de Despensa** e passa pela **Conferência**. Não há cadastro manual.

## Arquivos

- `src/app/(app)/minha-despensa/page.tsx`: a tela (`pantry.use`).
- `src/app/api/despensa/**`: rotas finas (tabela abaixo).
- `src/features/despensa/`:
  - `constants.ts`: unidades, formatos e limites, textos da tela;
  - `schemas.ts`: item da conferência, ajuste, resposta do agente e filtros;
  - `normalize.ts`: nome normalizado, código de barras e `escapeRegex` (a função única de escape da busca);
  - `units.ts`: conversão de unidades e o passo do − / + (`QUANTITY_STEPS`, `stepQuantity`);
  - `grouping.ts`: `groupPantryItems`, o agrupamento da lista por categoria;
  - `merge.ts`: `planMerge`, as regras de soma;
  - `agent/`: definição do agente, prompt e leitura da resposta;
  - `server/`: configuração do agente, leitor, envio, itens, conferência de leituras paradas e rotina de limpeza;
  - `hooks/usePantry.ts` e `components/`: a tela e a aba do agente (ver "Tela" abaixo).
- `src/components/ui/photo-picker.tsx`: `PhotoPicker` genérico, com as opções **Galeria** e **Câmera**, e o hook
  `usePhotoInputs` (inputs e triagem de tipo e tamanho, ponto único também para os atalhos do envio fechado).
- `src/components/ui/responsive-panel.tsx`: `ResponsivePanel` (painel inferior ou tela cheia no celular, janela a
  partir de `md`).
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
- **Tela (FOM-2, mobile first: celular de 360 a 430 px primeiro, depois tablet e desktop):** ver a seção "Tela".
- **Rotina diária `despensa-limpar-envios` (03:30):** descarta envios em `rascunho`, `conferencia` ou `erro` sem
  mudança há mais de 7 dias e apaga as fotos registradas para exclusão (inclusive as que o Storage recusou antes).

## Tela

Mesma hierarquia em todas as larguras, centralizada (`max-w-3xl`, `lg:max-w-5xl`). Todo alvo de toque tem no mínimo
44 px no celular (`h-11`, compacto a partir de `md`) e nenhuma ação depende de hover. Animações pelo Framer Motion,
que respeita `prefers-reduced-motion` (`MotionConfig reducedMotion="user"`); indicadores giratórios têm
`motion-reduce:animate-none`.

### Envio (`SubmissionComposer`)

- No topo, logo abaixo do cabeçalho "Minha despensa" e do aviso "Não foi possível atualizar o envio…" (quando
  houver). A lista vem logo depois, na primeira dobra.
- **Fechado:** o campo "O que você comprou?" (uma linha) e os botões "Nota fiscal" e "Embalagem". Cada um abre um menu
  com **Galeria** e **Câmera**; a foto escolhida já sobe (como nota ou embalagem) e o envio expande. Com conteúdo, o
  fechado mostra o resumo "Rascunho: 2 fotos · texto" (e "· N fotos enviando" durante o upload).
- **Expande no lugar** ao tocar no campo, digitar ou adicionar uma foto: texto (até 4.000 caracteres), seções "Nota
  fiscal" e "Embalagens" com miniaturas, "Ler com IA" (largura toda no celular), "Descartar envio" (confirmação
  "Descartar o envio?") e "Fechar". Recolher não desmonta nada: texto, fila de fotos e uploads continuam.
- **Ao carregar:** abre expandido só se o rascunho já tem texto ou fotos (`draftHasContent`); rascunho vazio (por
  exemplo, de outra aba) fica fechado.
- **Lendo:** o envio vira a faixa "Lendo o envio… isso pode levar alguns segundos."; a lista continua utilizável.
- **Erro:** faixa "Não foi possível ler o envio." com "Tentar novamente"; texto e fotos ficam. **Nenhum item** e
  **agente indisponível** aparecem como aviso no topo do envio (indisponível: campo e atalhos desabilitados).
- **Fotos subindo:** cada miniatura mostra o percentual real (`onUploadProgress` do axios, repassado por
  `useAddPantryPhoto({ onProgress })`). Continuam os bloqueios e as mensagens de hoje.

### Conferência (`ReviewPanel`)

- Com o envio em `conferencia`, a tela mostra **só** a conferência (sem cabeçalho da página, envio ou lista); a lista
  volta ao salvar ou descartar.
- Topo: "Conferência", a descrição e o resumo "N itens · M incompletos" (sem pendências, só "N itens"; singular
  "1 item", "1 incompleto").
- **Cartões resumidos** (`ReviewItemCard`): capa ou ícone, nome, quantidade e unidade, marca, "Não está na nota", "Será
  somado a…" e os problemas do item incompleto (destacado). Em `lg`, duas colunas.
- **Ordem:** incompletos primeiro, calculada uma única vez ao abrir (`reviewDisplayOrder`); editar não reordena. Os
  rascunhos continuam na ordem da IA: o aviso de soma e o corpo do salvar não mudam com a ordem da tela.
- **Edição completa** (`ReviewItemSheet`): tela cheia no celular, janela a partir de `md`, com todos os campos, as
  "Informações nutricionais" recolhidas e as fotos (Usar/Tirar e Capa). Cada mudança vale na hora; "Concluir" só
  volta, e "Remover da conferência" fica no rodapé do painel.
- **Barra de ações** (`ReviewActionBar`): "Cancelar" (confirmação "Descartar a conferência?") e "Salvar na despensa"
  ("Salvando…"), presa à base da área que rola (`sticky bottom-0`, depois do último cartão, então não o cobre).
  Salvar só libera sem incompletos; com pendências, a barra mostra "Complete os itens destacados para salvar.". A área
  segura já vem do padding da casca (`SAFE_AREA_PADDING` do `AppShell`) e não é somada de novo. A conferência
  preenche a altura útil (`min-h-full` + `flex-1`) e a barra tem `mt-auto`: com poucos itens ela fica na base da tela.
- **Pendências de um item** (`reviewDraftIssues`, fonte única do destaque do cartão, do editor, do resumo e do
  salvar): nome, quantidade maior que zero, unidade e qualquer outro campo que o schema do salvar recusa, com a
  mensagem do campo (ex.: "Revise as categorias (até 20, com até 40 caracteres cada)").
- **Foco:** fechar a edição (Concluir, Fechar, Esc) devolve o foco ao cartão tocado, guardado no próprio clique (sem
  depender de o navegador tê-lo focado, como no Safari); se o item saiu da conferência, o foco vai para a conferência,
  mesmo com o cartão ainda na página durante a animação de saída. Os campos da edição (texto, números, unidade,
  categorias e o "X" das categorias) e as opções das listas abertas (unidade e sugestões de categoria) têm 44 px no
  celular (`ChipInput` com `touch`, que repassa ao `AutocompleteList`).
- Sem itens: "Nenhum item na conferência. Cancele para fazer um novo envio." e salvar desabilitado.

### Lista (`PantryList`)

- Cabeçalho preso ao topo ao rolar (`sticky top-16 lg:top-0`: abaixo do cabeçalho móvel da casca, que tem 64 px fixos
  até `lg`): "Itens" com o total da despensa ("N itens", mesmo com filtro), a busca "Buscar por nome" e os chips de
  categoria (faixa horizontal rolável, seleção múltipla, "Todas" limpa; sem categorias, não aparecem). O filtro
  continua no servidor (`?categorias=`).
- **Grupos** (`groupPantryItems`): cada item uma vez, no grupo da **primeira** categoria; grafias que só diferem em
  acento ou caixa formam um grupo, com o rótulo da primeira grafia encontrada ao percorrer os itens em ordem
  alfabética; "Sem categoria" no fim; grupos e itens em ordem alfabética, "Em falta" no fim do grupo, esmaecidos e com
  o selo. Filtrar por uma categoria que não é a primeira acha o item, mas ele aparece no grupo da primeira.
- **Recolhíveis:** título "Grãos · 4"; o estado vale só enquanto a tela está aberta. Com busca ou filtro, todos
  abrem; o que a pessoa fechar com o filtro ativo vale até o filtro mudar (aplicar, limpar ou reaplicar abre de novo).
  Abrir e fechar só animam sem movimento reduzido (`motion-safe:`). O conteúdo de um grupo fechado não é montado e as miniaturas carregam sob demanda. Em `lg`, duas colunas.
- **Linha:** a linha inteira é o alvo de toque ("Abrir <nome>"), com miniatura, nome, quantidade e marca.
- **Painel do item** (`PantryItemSheet`): painel inferior no celular, janela a partir de `md`. Detalhes só de leitura
  (capa, marca, categorias, código de barras e "Informações nutricionais" recolhidas, só quando há dados), a
  quantidade com − / + (passo 1 para unidade, 100 para g e ml, 0,5 para kg e L; o − para em 0, o campo aceita
  qualquer valor ≥ 0), "Salvar" (habilitado só com valor válido e diferente do atual) e "Remover" com a confirmação
  "Remover <nome> da sua despensa?". Cada abertura monta um painel novo: fechar sem salvar descarta a mudança. Resposta
  404 (item removido em outra aba) fecha o painel e relê a lista. O selo "Em falta" do painel acompanha a quantidade
  em edição. O passo nunca inverte o sentido (como `addQuantity`: se o arredondamento levaria o + a um valor menor ou
  igual, fica o resultado exato). Fechar devolve o foco à linha tocada (guardada no clique); se o item saiu (removido
  ou 404), ao título "Itens", mesmo que a linha ainda esteja na página até a lista ser relida.
- Estados: skeleton com o formato de grupos e linhas, "Não foi possível carregar a sua despensa" com tentar de novo,
  "Sua despensa está vazia" e "Nenhum item encontrado" (com busca ou filtro).

### Pendências de conferência visual (FOM-2)

O ambiente de testes não mede layout. Ficam **abertas** até serem conferidas na tela renderizada:

- ausência de rolagem horizontal e elementos cortados em 360, 390 e 430 px, e conferir em ~768 px e ≥ 1024 px;
- busca e chips presos logo abaixo do cabeçalho móvel, sem cobrir nem ficar por baixo dele;
- barra da conferência encostada na base, acima da barra de gestos no app instalado, sem cobrir o último cartão,
  com lista curta (1 item ou nenhum) e longa;
- modos Claro e Escuro e movimento reduzido;
- menu Galeria/Câmera abrindo o seletor de arquivos no Safari do iOS (chamada dentro do gesto, no `onSelect`).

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
  - `despensa-rules.test.ts`: unidades, passo do − / +, normalização, schemas e busca com `(`/`[`;
  - `despensa-grouping.test.ts`: agrupamento da lista;
  - `despensa-agent.test.ts`: prompt, resposta e modalidade;
  - `despensa-reader.test.ts`: arquivos, `endUser`, reserva e formato;
  - `despensa-submissions.test.ts`: fotos, leitura, parada, cancelar e salvar;
  - `despensa-ownership.test.ts`: isolamento entre contas, 404, 403 e auditoria;
  - `despensa-permission.test.ts`: migração única e seed.
- `__tests__/components/`:
  - `photo-picker.test.tsx` (inclui `usePhotoInputs` e o percentual);
  - `responsive-panel.test.tsx` (`ResponsivePanel` e `ConfirmDialog` com `touch`);
  - `despensa-composer.test.tsx`: envio fechado, expandido e retomado, menu Galeria/Câmera e percentual;
  - `despensa-composer-queue.test.tsx`: fila de fotos presa ao rascunho;
  - `despensa-review.test.tsx`: cartões, resumo, ordem calculada uma vez, painel de edição e barra;
  - `despensa-list.test.tsx`: grupos, chips, painel do item (− / +, salvar, remover, 404);
  - `despensa-screen.test.tsx`;
  - `pantry-agent-tab.test.tsx`.
- `__tests__/helpers/memory-model.ts` é um modelo Mongoose em memória para os testes de serviço.
