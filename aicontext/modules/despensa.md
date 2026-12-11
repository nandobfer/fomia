# Módulo: Minha despensa

## Estado

**Implementado** (FOM-1; tela redesenhada mobile first no FOM-2; dois botões, várias fotos com capa e o depara da nota
no FOM-10; o envio num modal aberto por FAB no FOM-12). Cada pessoa tem a própria lista de alimentos. Todo item novo entra por um **envio** lido pelo **Agente de
Despensa**: **"Adicionar produto"** (fotos de UM produto, com o código de barras lido no aparelho), **"Enviar nota"**
(fotos da nota fiscal, seguidas do **depara** de cada item com um produto da despensa) ou o texto "O que você comprou?".
O produto já cadastrado pelo código **grava direto** (+1 embalagem); produto novo passa pela **Conferência**. Não há
cadastro manual. A câmera própria (FOM-6/7/8) e o escaneador contínuo (FOM-5) saíram na FOM-10: a Câmera é a nativa do
aparelho (`<input capture="environment">`).

## Arquivos

- `src/app/(app)/minha-despensa/page.tsx`: a tela (`pantry.use`).
- `src/app/api/despensa/**`: rotas finas (tabela abaixo).
- `src/features/despensa/`:
  - `constants.ts`: tipos de embalagem, unidades do conteúdo, tipos de envio, formatos e limites, textos da tela;
  - `schemas.ts`: item da conferência (e a proposta, que aceita nome vazio), ajuste, capa, depara, resposta do agente
    e filtros;
  - `normalize.ts`: nome normalizado, código de barras e `escapeRegex` (a função única de escape da busca);
  - `units.ts`: conversão do conteúdo, a identidade da embalagem (`samePackaging`), a exibição (`formatPackaging`) e o
    passo do − / + (`stepQuantity`);
  - `legacy.ts`: `legacyToPackaging`, o formato antigo (`quantidade` + `unidade`) em embalagens × conteúdo (migração);
  - `grouping.ts`: `groupPantryItems`, o agrupamento da lista por categoria;
  - `merge.ts`: `planMerge`, as regras de soma, e `addNotaNames` (os nomes da nota acumulados);
  - `photos.ts`: a capa (`withCover`, `appendPhotos`, `setCover`, `prependAsCover`, `removePhoto`, `coverOf`);
  - `product-reading.ts`: código + rótulo → um produto (`combineProductReading`), gravar direto ou conferir
    (`decideProductSave`) e a leitura aplicada ao produto cadastrado (`applyProductReading`);
  - `depara.ts`: a similaridade do depara (`suggestDeparaTarget`, `deparaTokens`) e o filtro do seletor
    (`filterDeparaProducts`); `depara-choices.ts`: as escolhas da tela (sugestão, decidido, corpo do Concluir,
    `localStorage`);
  - `barcode/`: `gtin.ts` (`validGtin`, `acceptableDetectedCodes`), `detector.ts` (`createCodeDetector`, nativo ou
    ponyfill com o `.wasm` em `public/vendor/zxing/`) e `photo-codes.ts` (`detectPhotoCodes`, a leitura na foto);
  - `agent/`: definição do agente, prompt (por tipo de envio) e leitura da resposta (`readAgentAnswer`,
    `readNotaAnswer`);
  - `server/`: configuração do agente, leitor, envio (`submissions.ts`), gravar direto (`product-save.ts`), depara
    (`depara.ts`), gravação comum dos itens (`item-persist.ts`), itens, leituras paradas e rotina de limpeza;
  - `hooks/usePantry.ts` e `components/`: a tela e a aba do agente (ver "Tela" abaixo); `components/depara/`: o depara;
  - `hooks/usePhotoUploadQueue.ts`: a fila de fotos presa ao rascunho (envio e produto novo do depara), com a leitura
    do código de barras antes do upload.
- `src/components/ui/photo-picker.tsx`: `PhotoPicker` genérico, com as opções **Galeria** e **Câmera** (o input nativo
  `capture="environment"`), e o hook `usePhotoInputs` (inputs e triagem de tipo e tamanho, ponto único também para os
  botões do envio fechado e a foto do painel do item).
- `src/components/ui/search-picker.tsx` e `field-trigger.tsx`: o seletor com busca do depara (o mesmo do Opex).
- `src/components/ui/responsive-panel.tsx`: `ResponsivePanel` (painel inferior ou tela cheia no celular, janela a
  partir de `md`).
- `src/lib/db/models/PantryItem.ts` (`pantry_items`), `PantrySubmission.ts` (`pantry_submissions`) e
  `PantrySaveReceipt.ts` (`pantry_save_receipts`, a confirmação do gravado direto, TTL de 1 dia).
- `src/lib/db/models/AppMigration.ts` (`app_migrations`), `src/lib/db/migrations/grant-pantry-permission.ts`,
  `migrate-pantry-packaging.ts` (FOM-3) e `migrate-pantry-photo-cover.ts` (FOM-10).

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
| `quantidade` | **Número de embalagens**, com decimais. Maior que zero na conferência; depois de salvo pode ser 0 ("Em falta") |
| `embalagem` | Tipo da embalagem, lista fechada: `unidade`, `pacote`, `caixa`, `lata`, `garrafa`, `pote`, `saco`, `sache` ("sachê"), `frasco`, `bandeja`, `granel` ("porção a granel", vendido por peso ou volume). Rótulos no singular e no plural |
| `conteudoValor`, `conteudoUnidade` | Conteúdo de **uma** embalagem: valor maior que zero e unidade `mg`, `g`, `kg`, `ml`, `l` ("L") ou `unidade` (contagem dentro da embalagem: "caixa com 12 unidades"). Os dois juntos ou os dois vazios |
| `categorias` | Várias, texto livre, sem repetidas (comparadas sem acento nem caixa) |
| `marca`, `codigoBarras` | Opcionais. O código de barras é gravado só com dígitos e letras e é **único por pessoa** (índice único parcial `pantry_items_user_barcode_unique` em `{ userId, codigoBarras }`, só quando há código): o mesmo código é sempre a mesma embalagem, com o mesmo conteúdo |
| `validade` | Opcional, `AAAA-MM-DD`, lida no rótulo; a leitura mais recente sobrescreve. A ficha mostra "31/03/2027" (FOM-10) |
| `nomesNota`, `nomesNotaNormalizados` | Nomes com que o produto apareceu nas notas (depara), sem repetir (sem acento nem caixa), o mais recente por último; servem à similaridade do depara e a ficha mostra o mais recente como "Nome na nota" (FOM-10) |
| `nutricional` | Porção (valor e unidade), kcal, carboidratos, açúcares totais e adicionados, proteínas, gorduras totais, saturadas e trans, fibra (g) e sódio (mg). Todos opcionais |
| `nutricionalExtra` | Linhas livres: nome, valor e unidade |
| `fotos` | Fotos do produto, **até 12** (`PANTRY_ITEM_PHOTOS_MAX`), cada uma com `capa` (FOM-10): com fotos, sempre **exatamente uma** capa (`withCover`; item antigo sem marcação: a primeira). A capa é a miniatura da lista, a do topo do painel e a da opção do seletor do depara. Foto acrescentada (gravar direto, soma da conferência, depara) nunca troca a capa; num produto sem foto, a primeira nova vira a capa. O teto vale só para as fotos **novas**: as que o item já tem nunca saem — nem num item antigo com mais de 12 (`capPhotos` só limita as do envio) — e acima dele as novas não entram e a tela avisa "<nome> já tem 12 fotos; as novas não foram guardadas." |

Exibição (`formatPackaging`): "2 caixas de 1 kg", "1 caixa de 20 mg", "1 caixa com 12 unidades", "3 unidades" (sem
conteúdo), "1,5 pacote de 500 g". Singular quando 0 < quantidade < 2; plural no resto. Nada é achatado no total.

### Migração do formato antigo (`migrate-pantry-packaging`, FOM-3)

Até a FOM-1/FOM-2 o item tinha um único par `quantidade` + `unidade` (`unidade`, `g`, `kg`, `ml`, `l`). A migração roda
a cada subida, **antes** de `ensure-app-indexes`, e é idempotente (cada passo só pega o que ainda está no formato
antigo; a segunda execução não muda nada):

1. itens sem `embalagem` (`legacyToPackaging`): g, kg, ml ou L com quantidade maior que zero viram **1 unidade com esse
   conteúdo** ("96 g" → "1 unidade de 96 g"); `unidade` mantém a contagem, sem conteúdo; quantidade 0 vira 0 unidade,
   sem conteúdo. O campo `unidade` sai. Auditoria `MIGRAR_EMBALAGEM_DESPENSA` por item (antes/depois);
2. código de barras vazio vira `null` (fica fora do índice único);
3. propostas de conferências abertas no formato antigo são convertidas pela mesma função, e a `revisao` sobe (a aba
   antiga recebe 409);
4. enquanto o índice único não existe: itens da mesma pessoa com o mesmo código são somados no **mais antigo**
   (`mergeInto`; os outros são apagados e as fotos passam para ele, nada sai do Storage; auditoria
   `MESCLAR_CODIGO_DESPENSA` com os dados de todos os itens do grupo); depois o índice único parcial é criado e
   conferido em `indexes()`. Cada grupo é **lido e recalculado dentro da transação**, e cada escrita só vale sobre a
   `versao` lida: um grupo que outra instância já mesclou vira operação sem efeito, e um ajuste confirmado no meio
   faz o grupo ser relido e somado sobre ele (até 3 vezes; depois, a subida falha). Soma não finita (mesma regra do
   salvar) não altera nada e para a subida com o motivo (`MergeOverflowError`);
5. só então o índice antigo (mesmas chaves, sem unicidade), localizado pelas chaves, é removido; "índice
   inexistente" (outra instância removeu antes) conta como sucesso.

Cada mudança (item convertido, códigos vazios, proposta, grupo mesclado) é uma transação que grava junto:

- a **auditoria pendente** (`pending_audits`, `src/lib/audit/pending.ts`), com chave determinística. A coleção
  `audit_logs` é capped e não aceita escrita em transação, então o evento é publicado depois (`flushPendingAudits`, no
  início e no fim da migração) e só então sai da pendência. Uma falha na publicação para a subida e o evento fica
  para a próxima. O evento entra em `audit_logs` com um `_id` derivado da chave (`auditIdOf`: 12 bytes do SHA-256) e a
  chave vai em `dadosNovos.chaveAuditoria`: duas instâncias publicando a mesma pendência, ou uma retomada depois de
  publicar sem apagar a pendência, esbarram no `_id` e não duplicam o evento. A colisão só conta como publicada se o
  registro existente tem a mesma chave; com outra, a subida para. Como esse `_id` não segue o tempo, a tela de
  auditoria (`listAudit`, `src/features/audit/server/service.ts`) ordena pelo `timestamp` com o `_id` só de desempate,
  e o cursor da página leva os dois (`<timestamp em ms>_<_id>`): o evento aparece na posição da data dele e nenhuma
  página pula ou repete evento (`__tests__/features/audit-list.test.ts`). O índice `audit_logs_timestamp_id`
  (`{ timestamp: -1, _id: -1 }`) entrega essa ordem sem ordenar em memória (conferido com `explain` no banco real: sem
  estágio SORT) e é garantido na subida (`ensure-app-indexes`, depois do `init()` que cria a coleção capped; a subida
  espera os dois, `__tests__/lib/ensure-app-indexes.test.ts`). O cursor antigo (só o `_id`, de uma aba aberta antes
  da mudança) continua aceito e mantém a sequência na ordem em que ela começou (por `_id`, com o próximo cursor também
  só com o `_id`): trocar de ordem no meio repetiria ou pularia eventos. Uma listagem nova já começa no cursor
  composto;
- o **contador** em `app_migrations.resultado` (`pantry-packaging-v1`): `migrados`, `mesclados`,
  `propostasConvertidas` e `codigosVazios` são acumulados de todas as execuções, e `mantidos` é o número de itens que
  já estavam no formato novo quando a migração rodou pela primeira vez. Uma retomada depois de uma falha (ex.: no
  índice) não conta como "mantidos" os itens que a execução interrompida converteu. Antes de abrir o registro, a
  migração garante o índice único do nome em `app_migrations` (só ele; o do código de barras continua depois da soma
  dos repetidos): duas instâncias na primeira subida nunca criam dois registros, e quem perde a corrida (E11000) relê
  o registro do vencedor. Conferido no banco real com duas subidas simultâneas: um registro, nenhum evento repetido.

O resultado acumulado e o desta execução (`execucao`) vão para o log. Qualquer falha sobe até o `dbConnect()`: o app
não atende com o esquema pela metade. As migrações usam `withMigrationTransaction` (a conexão direta), porque rodam
dentro do `dbConnect()`.

- **Banco real antes do deploy (10/12/2026, leitura):** 1 item ("Macarrão instantâneo sabor curry indiano", 96 g, com
  código), nenhum código repetido e nenhum envio aberto. Esperado: 1 migrado, 0 mantidos, 0 mesclados. O resultado
  real fica em `app_migrations` depois da subida.
- **Validado num MongoDB 8.2 descartável (replica set):** o índice novo convive com o antigo de mesmas chaves (por
  isso a ordem é criar e depois remover); dois itens sem código (`null` ou sem o campo) são aceitos, o mesmo código
  da mesma pessoa dá E11000 e o mesmo código de outra pessoa é aceito; 5 itens antigos com um par repetido viraram 4
  (1 mesclado), com o índice antigo removido, e a segunda execução não mudou nada. Depois da revisão 1: o `$inc`
  em `resultado.*`, a pendência gravada na transação e a publicação em `audit_logs` (5 eventos, nenhuma pendência
  sobrando, nenhum evento repetido na segunda execução) também foram conferidos no banco real.

### Migração da capa e dos nomes da nota (`migrate-pantry-photo-cover`, FOM-10)

Registrada depois de `migrate-pantry-packaging`, roda a cada subida e é idempotente (a segunda execução não escreve).
Cada escrita só vale sobre a `versao` do item (ou a `revisao` do envio) que leu: se outra instância já atendendo gravar
uma foto, uma capa ou mudar o envio no meio, a migração relê e recalcula (até 5 vezes; depois, erro na subida) em vez
de regravar a lista antiga.
item com fotos e sem exatamente uma capa marcada ganha a capa na primeira (a regra antiga era "a primeira é a capa");
item sem `nomesNota` ganha as listas vazias; envios abertos perdem `codigoEscaneado` e o `papel` das fotos (campos do
escaneador, removido). Qualquer falha sobe até o `dbConnect()` e derruba a subida.

## Envio → Conferência (ou depara) → Lista

- **Um envio aberto por pessoa** (índice único em `pantry_submissions.userId`), com os status `rascunho`,
  `processando`, `conferencia` e `erro`. Salvar, concluir, gravar direto ou cancelar apaga o envio.
- **Tipo do envio (`modo`, FOM-10)**, decidido ao pedir a leitura (`submissionModeOf`): `nota` (tem foto de nota → o
  depara), `produto` (só fotos de produto → grava direto ou conferência de 1 item) ou `texto` (sem fotos →
  conferência, como antes). Envio aberto antes da FOM-10, sem `modo`, vale como `texto`.
- **Fotos:**
  - entram uma por requisição: `POST /api/despensa/envio/fotos`, em multipart, com os campos `foto` e `tipo` (`nota` ou
    `embalagem`); opcionais: `codigos` (JSON com os códigos de barras lidos no aparelho) e `itemNota` (foto do produto
    novo daquele item da nota, no depara);
  - **um tipo de foto por envio**: foto de nota num envio com foto de produto (ou o contrário) responde 409
    `SUBMISSION_KIND_MISMATCH` ("Um envio é de um produto ou de uma nota. Leia ou descarte este envio para trocar."),
    antes de subir nada;
  - formatos aceitos: JPG, PNG, WEBP e HEIC/HEIF; até 10 MB por foto; **até 8 fotos de produto** por envio (e por
    produto novo de um item da nota; 400 `PHOTO_LIMIT`); fotos de nota sem limite;
  - vão como vieram, sem conversão (decisão D2). HEIC só é lido pelos modelos que aceitam o formato; com os demais, a
    leitura falha;
  - as regras (estado do envio, tipo, teto) valem também na **escrita**: o `$push` só grava sobre a `revisao`
    conferida; outra foto ou uma leitura começada durante o upload fazem reler e conferir de novo, e a foto recusada é
    apagada (o mesmo para a foto do item salvo: o teto de 12 é conferido de novo na transação);
  - `codigos`: só ficam os aceitos (`acceptableDetectedCodes`: GTIN de 8, 12, 13 ou 14 dígitos com o dígito
    verificador certo, ou Code-128; sem repetir; até 5), em `fotos[].codigos`;
  - chave no Storage: `despensa/<userId>/envios/<envioId>/<fotoId>.<ext>`;
  - o `proxy` do Next aceita até 11 MB por requisição (`experimental.proxyClientMaxBodySize`). Um proxy na frente do
    app (nginx) precisa permitir o mesmo.
- **Código de barras lido no aparelho (FOM-10):** antes do upload, cada foto de produto passa por `detectPhotoCodes`
  (`barcode/photo-codes.ts`): o `BarcodeDetector` nativo (Chrome Android) ou o ponyfill ZXing em WASM servido pelo app
  (`/vendor/zxing/zxing_reader.wasm`), lendo a **imagem** em versões, na ordem, até achar um código ou passar de ~2 s:
  inteira, reduzida a 1600 px, em tons de cinza com o contraste esticado, o centro ampliado 2× e girada 90°. Nunca
  bloqueia: sem leitura (ex.: HEIC no Chrome, que o navegador não decodifica) devolve `[]` e fica a leitura da IA.
- **Leitura:**
  - `POST /api/despensa/envio/ler` grava o texto, decide o `modo`, muda o status para `processando` e responde **202**;
  - o agente roda em `runAfterResponse` (com as instruções do tipo: produto ou nota) e publica
    `despensa-envio-atualizado` (`{ id, status }`) em `private-user-{id}`;
  - sem Pusher, a tela consulta a cada 3 s enquanto há leitura em andamento (o envio ou o produto novo de um item da
    nota).
- **Resultado da leitura:**
  - `texto`: itens válidos → `conferencia`;
  - `produto`: ver "Adicionar produto" abaixo;
  - `nota`: os itens lidos vão para `linhasNota` e o status vira `conferencia` (o depara; ver "Depara da nota");
  - nenhum item: volta a `rascunho` com `semItens`, e a tela mostra "Nenhum item identificado. Tente outra foto ou
    descreva o item.";
  - falha ou resposta fora do formato: status `erro`, e a tela mostra "Não foi possível ler o envio." com "Tentar
    novamente".
  - Em todos os casos o texto e as fotos são mantidos.
- **Leitura parada:** `processando` há mais de 15 min vira `erro` (o envio e, no depara, a leitura de cada item). Isso
  é conferido na leitura do envio, a cada subida do processo (migração `reconcile-pantry-submissions`) e na rotina
  diária.
- **Sem agente disponível:** o envio fica desabilitado com "O cadastro por IA ainda não foi configurado. Fale com o
  administrador.". A rota de leitura responde 409 `PANTRY_AGENT_UNAVAILABLE`.
- **Conferência** (envios `texto` e `produto` novo):
  - edita todos os campos (inclusive a **validade**) e remove itens, inclusive as fotos de cada item: usar ou tirar
    qualquer foto de embalagem do envio e escolher a capa (a primeira);
  - mostra "Será somado a <nome> (<2 pacotes de 5 kg>)" pela mesma `planMerge` do servidor, "Mesmo código de barras de
    <nome>: vale a embalagem já cadastrada (<pacote de 5 kg>)." quando o código é igual e a embalagem não, e "Não
    está na nota" para embalagens sem item na nota;
  - só salva com nome, embalagens maior que zero, tipo da lista e conteúdo completo (valor e unidade, ou nenhum); os
    itens incompletos ficam destacados. A proposta guardada pode vir **sem nome** (só o código lido): o cartão
    "Item sem nome" fica destacado com "Informe o nome";
  - "Cancelar" (com confirmação) apaga o envio e as fotos sem gravar nada.
- **Envio mostrado (aba antiga):** toda mudança sobe a `revisao` do envio. Ler (`{ texto, id, revisao }`; sem envio
  na tela, `id`/`revisao` nulos e só vale para um envio novo, criado por inserção: se a pessoa já tem um envio aberto,
  mesmo um rascunho vazio de outra aba, o índice único recusa e a resposta é 409, sem alterar o envio existente), salvar (`{ id, revisao, itens }`), concluir o depara e cancelar
  (`?id=&revisao=`) só valem sobre o envio e a revisão que a tela mostrou; outro envio ou outra revisão
  responde 409 `SUBMISSION_CHANGED` e a tela relê o estado.
- **Leitura por tentativa:** cada leitura grava um id de `tentativa`; só ela grava o resultado. Antes de chamar a IA,
  a leitura confere de novo a disponibilidade da corrente que vai executar (principal e reservas); indisponível, o
  envio vai para `erro` com "Tentar novamente", sem chamar o modelo. Uma leitura expirada
  que termina depois de uma nova tentativa é descartada.
- **Salvar** (conferência; envio de nota responde 409, quem grava é o depara):
  - só aceita um subconjunto das propostas daquela conferência (chaves únicas; item não proposto: 400
    `REVIEW_ITEM_UNKNOWN`), com os campos editados;
  - copia antes as fotos de embalagem usadas para `despensa/<userId>/itens/<itemId>/<fotoId>-<tentativa>.<ext>`: a
    chave é exclusiva da tentativa de salvamento, então a limpeza de um salvamento concorrente que perdeu nunca apaga a
    foto gravada pelo vencedor. As fotos acrescentadas a um produto mantêm a capa dele e param no teto de 12 (as que
    passam são contadas em `fotosDescartadas` e a tela avisa);
  - numa **transação** do MongoDB (o banco é um replica set, `src/lib/db/transaction.ts`): soma cada item existente só
    sobre a `versao` que leu, cria os novos, apaga o envio e registra as fotos dele para exclusão. Falha no meio não
    grava nada (as cópias são descartadas), então tentar de novo não soma em dobro;
  - item alterado no meio (ex.: ajuste de quantidade confirmado) ou o mesmo código de barras gravado por outro
    salvamento simultâneo (E11000 do índice único): o plano é refeito sobre o estado atual e soma no item que o outro
    gravou (até 3 vezes; depois, 409 `PANTRY_CHANGED`);
  - soma que passa do maior número finito (embalagens ou conteúdo a granel) não é gravada (400 `QUANTITY_OVERFLOW`);
  - audita `SALVAR_DESPENSA` (com o `modo` e as fotos descartadas).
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
- **Exclusão de fotos (`pantry_storage_trash`):** cancelar, remover item, remover foto, salvar, gravar direto e
  concluir o depara registram as chaves na mesma transação que tira a referência; elas saem do registro só quando o
  Storage confirma. Falha do Storage fica para a rotina diária.
- **Lista:**
  - ordem alfabética, com busca por trecho do nome (regex escapada) e filtro por uma ou mais categorias, comparadas
    sem acento nem caixa (`categoriasNormalizadas`): a opção "Grãos" acha também os itens gravados com "graos";
  - um item salvo só permite **ajustar a quantidade de embalagens** (`{ quantidadeEmbalagens ≥ 0 }`, auditoria
    `AJUSTAR_QUANTIDADE_DESPENSA` com a embalagem e o conteúdo, sobe a `versao`) e **remover**. O payload antigo
    (`{ quantidade }`, de uma aba aberta antes da FOM-3, quando o número podia ser peso ou volume) responde **409**
    `PANTRY_CLIENT_OUTDATED` ("A tela está desatualizada. Recarregue a página e ajuste a quantidade de novo.") sem
    gravar nada: 90 g nunca vira 90 embalagens; corrigir a embalagem ou o conteúdo é remover e fazer um
    envio novo (D3 da FOM-3); com a confirmação "Remover <nome> da sua despensa?", apagando as fotos (auditoria
    `REMOVER_ITEM_DESPENSA`);
  - com quantidade 0, o item aparece como "Em falta";
  - trocar, inserir ou remover a foto da capa pelo painel (FOM-11; auditoria `ADICIONAR_FOTO_DESPENSA` e
    `REMOVER_FOTO_DESPENSA`) e escolher a capa entre as fotos na galeria (FOM-10; `PUT /api/despensa/itens/{id}/capa`,
    auditoria `DEFINIR_CAPA_DESPENSA`), ver "Foto do item no painel" e "Galeria do produto" na seção "Lista".
- **Tela (FOM-2, mobile first: celular de 360 a 430 px primeiro, depois tablet e desktop):** ver a seção "Tela".
- **Rotina diária `despensa-limpar-envios` (03:30):** descarta envios em `rascunho`, `conferencia` ou `erro` sem
  mudança há mais de 7 dias, passa a `erro` as leituras paradas (envio e itens do depara) e apaga as fotos registradas
  para exclusão (inclusive as que o Storage recusou antes); uma reserva de foto do item ainda no prazo (`liberarEm` no
  futuro, FOM-11) fica para a próxima rodada.

## Adicionar produto (FOM-10)

O botão "Adicionar produto" leva fotos de **um** produto (frente, verso, rótulo, tabela, código de barras; até 8). A
leitura junta o código lido no aparelho e o rótulo lido pela IA (`combineProductReading`, puro):

1. **Código:** o lido na foto vale primeiro; sem ele, o que a IA leu, **só com o dígito verificador certo** (a IA pode
   errar um dígito); sem nenhum, o produto fica sem código. Fotos com códigos diferentes nunca gravam direto.
2. **Rótulo:** a instrução pede um item só; mais de um são juntados (o primeiro, completado pelos outros). Todas as
   fotos ficam com o produto, as que a IA apontou primeiro (a frente, que vira a capa).
3. Só o código, sem rótulo legível: proposta mínima (sem nome, 1 unidade, com as fotos). Nada lido: `rascunho` com o
   aviso "Nenhum item identificado".
4. **Nenhuma leitura bloqueia a outra:** a IA falhando (provedor fora, JSON inválido) não inutiliza o código lido no
   aparelho — segue como "só o código" (grava direto ou conferência). Só vira `erro` ("Não foi possível ler o envio.")
   quando também não há código aproveitável. O mesmo vale para a leitura do produto novo no depara.

`decideProductSave`: o código lido (único) já é de um produto da despensa → **grava direto**; senão (sem código,
código novo ou códigos divergentes) → **conferência** de 1 produto novo.

**Gravar direto** (`server/product-save.ts`, sem conferência), pela `applyProductReading` (pura):

- soma as embalagens lidas (1, salvo o texto dizer outra) pela regra de sempre (`mergeInto`: granel soma o conteúdo);
- **o rótulo sobrescreve** o que trouxe: nome, marca, conteúdo (só com valor e unidade juntos, e fora do granel), cada
  campo nutricional lido (os não lidos ficam), as linhas extras (quando vierem) e a validade; categorias são juntadas;
  **tipo da embalagem e código ficam**; sem rótulo legível (só o código), só soma e acrescenta as fotos;
- as fotos são **sempre acrescentadas** (decisão do plano), sem trocar a capa, até 12; as que passam ficam de fora
  (contadas);
- numa transação: o item só sobre a `versao` lida (até 3 tentativas; conflito ou E11000 refazem) e o envio só se ainda
  estiver nesta leitura (`tentativa`); as cópias das fotos são feitas antes e descartadas se nada for gravado. O
  produto que saiu ou trocou de código no meio vira conferência (produto novo);
- audita `ATUALIZAR_PRODUTO_DESPENSA` (antes e depois, as embalagens somadas, os campos do rótulo alterados e as
  fotos descartadas; nada do conteúdo das fotos) e publica `{ id, status: "gravado", itemId, embalagens,
  fotosDescartadas }`;
- a tela avisa "<nome>: +1 <embalagem> na despensa" (com o item relido) e, com fotos de fora, "<nome> já tem 12 fotos;
  as novas não foram guardadas." (sem o produto na lista, o genérico "N fotos não foram guardadas: o produto já tem 12
  fotos."). A gravação também deixa uma **confirmação consultável** (`pantry_save_receipts`, na mesma transação, some
  em 1 dia pelo índice TTL): sem Pusher, quando a consulta deixa de devolver o envio de produto em leitura (nenhum
  envio, ou outro rascunho aberto por outra aba), lê `GET /api/despensa/envio/gravado?id=<envio>` e dá os mesmos
  avisos ("Envio concluído na despensa." quando o produto não está na lista). Sem confirmação (cancelado ou
  descartado), nada é anunciado. Se a consulta da confirmação falha (rede, 503), o envio continua pendente e a consulta
  periódica (que segue a cada 3 s enquanto há confirmação pendente) tenta de novo; só a resposta do servidor (com ou
  sem confirmação) encerra a espera, e o aviso sai uma vez. A consulta da confirmação tem prazo de 10 s
  (`SAVE_RECEIPT_TIMEOUT_MS`, cancelada por `AbortController`): uma conexão que não responde conta como falha e libera
  a próxima tentativa. A confirmação é consultada por fora da consulta do envio,
  que publica o rascunho na hora: uma foto gravada enquanto a confirmação demora nunca é desfeita por uma leitura
  antiga.

## Depara da nota (FOM-10)

"Enviar nota" leva fotos da nota fiscal. A leitura pede, para cada linha de produto, a linha como impressa
(`descricaoNota`, `codigoNota`, `quantidadeNota`, `unidadeNota`, `valorTotal`) e o item convertido (nome genérico,
embalagens, conteúdo). O resultado vai para `linhasNota[]` (`{ chave, descricao, codigo, quantidadeNota, unidadeNota,
valor, item }`) com o envio em `conferencia` e `modo: nota`. A nota continua a **fonte de verdade** da quantidade.

- **Sugestão** (`suggestDeparaTarget`, pura), o PRIMEIRO produto mais parecido, nesta ordem:
  1. **código igual** ao `codigoBarras` do produto. Os códigos da linha (o impresso na nota e o que a IA leu) são
     separados em GTIN confiável (dígito verificador certo) e código interno. Se os dois campos trazem **GTINs válidos
     e diferentes** (ex.: o GTIN e um código interno de 13 dígitos que fecha o verificador), não há fonte inequívoca e
     **nada é sugerido**. Com um GTIN só: igual ao do produto vence tudo; **diferente do GTIN do produto afasta** o
     produto, que não é sugerido nem pelo nome da nota nem pelo nome (o mesmo leite em 500 ml e 1 L). Código interno
     (sem formato de GTIN) só casa por igualdade com um código também não-GTIN e não é evidência contra. A escolha
     manual no seletor continua livre;
  2. **nome da nota já visto**: a descrição normalizada é igual a um dos `nomesNota` do produto;
  3. **nome do produto**: TODAS as palavras do nome do produto (sem acento nem caixa, sem medidas, números e
     conectivos) aparecem na descrição ou no nome que a IA deu à linha; abreviações de nota valem por um dicionário
     curto (`NOTA_ABBREVIATIONS`: INT→integral, DESN→desnatado, COND→condensado, REFRIG→refrigerante, FEIJ→feijão…) e
     por prefixo de 4+ letras ("CARIOC" → "carioca"; 3 letras só pelo dicionário: "SAL" não vira "salsicha"). Vence o
     que casa mais palavras (o mais específico: "LEITE INT" → "Leite integral", não "Leite"), depois o que tem a marca
     citada; empate, o primeiro em ordem alfabética. Sem candidato, o item fica **vazio** ("LEITE DESN" nunca vira
     "Leite integral").
- **Tela (`DeparaPanel`)**, em tela cheia como a conferência: "Itens da nota", o resumo "N itens · M sem produto" e,
  por item (`DeparaLineCard`), a descrição, "2 UN · R$ 9,98", o produto escolhido no seletor (`ProductSearchPicker`:
  o `SearchPicker` com `FieldTrigger`, a capa e o nome; a busca filtra sem acento por nome, marca e nomes da nota, pelo
  trecho do código como exibido (inclusive Code-128 com letras, sem caixa) e pelos dígitos dele; cada opção tem a capa à esquerda e, abaixo do nome, o código ou a embalagem), a quantidade a
  somar (`QuantityStepper`; a granel, só leitura, como na nota), "Criar produto novo" e "Ignorar item" / "Desfazer".
  O item sem produto fica em destaque. **Concluir** só libera com todos decididos ("Escolha o produto, crie um novo ou
  ignore cada item da nota antes de concluir."). As escolhas ficam no `localStorage`
  (`fomia:despensa:depara:<envioId>`) e sobrevivem a recarregar.
- **Produto novo** (`DeparaNewProduct`, foto **obrigatória**): Galeria ou Câmera; as fotos sobem com `itemNota` e os
  códigos lidos; "Ler com IA" (`POST /api/despensa/envio/depara/ler`, 202) roda a leitura daquele item em segundo
  plano, com tentativa própria em `deparaLeituras[]` (`processando` / `pronto` / `vazio` / `erro`; parada há 15 min
  vira `erro`). A leitura usa a mesma `combineProductReading`, com a linha impressa no prompt: o **nome vem do
  rótulo**, a **quantidade vem da nota**. Código lido de um produto já cadastrado → o item vira vínculo ("Já está na
  despensa: vinculado a <nome>"), e esse vínculo **leva o rótulo e as fotos lidos** (`leituraId`). O produto lido
  abre no editor da conferência ("Conferir produto"), com o "Nome na nota" só de leitura; ele só é criado ao concluir.
  "Desfazer produto novo" / "Escolher da despensa" voltam ao seletor. Até 8 fotos por item: no teto, Galeria e Câmera
  ficam desabilitadas e **remover continua**; um lote maior sobe só o que cabe e avisa "N fotos não entraram: o limite
  é de 8 fotos por produto." (o envio de "Adicionar produto" faz o mesmo).
- **A leitura vale para as fotos lidas e é identificada:** cada leitura guarda os ids das fotos
  (`deparaLeituras[].fotos`) e o próprio id (`deparaLeituras[].id`, a tentativa que a produziu). O produto lido e o
  vínculo vindo dela guardam esse `leituraId`. Acrescentar ou remover uma foto do item tira a leitura dele (na mesma
  gravação); uma leitura nova (mesmo das mesmas fotos, em outra aba) troca o id. Em qualquer dos dois, a tela descarta o
  produto lido (ou o vínculo), mostra "A leitura deste produto mudou (fotos trocadas ou lida de novo). Leia com IA de
  novo antes de concluir." e volta o "Ler com IA" — inclusive quando só o estado final chega, sem o intermediário.
- **Concluir** (`POST /api/despensa/envio/depara/concluir`, `{ id, revisao, linhas: [{ chave, destino }] }`;
  `destino`: `{ tipo: "existente", id, quantidade, leituraId? }`, `{ tipo: "novo", item, leituraId }` ou
  `{ tipo: "ignorar" }`):
  - cada item da nota exatamente uma vez (400 `DEPARA_ITEM_UNKNOWN`) e todos decididos (400 `DEPARA_INCOMPLETE`);
    produto novo sem foto: 400 `DEPARA_PHOTO_REQUIRED`; produto escolhido que não está na despensa: 404; produto novo
    (ou vínculo com `leituraId`) cujo `leituraId` não é a leitura `pronto` atual do item, feita das fotos atuais: 409
    `DEPARA_READING_STALE`; vínculo com `leituraId` para um produto que não é o que a leitura identificou
    (`existenteId`), ou cujo código não é mais o lido: 409 `DEPARA_READING_MISMATCH` ("O produto lido não é o escolhido.
    Escolha o produto de novo ou leia com IA de novo.");
  - vínculo escolhido no seletor: `applyProductReading` sem rótulo, somando a quantidade escolhida e acrescentando o
    nome da nota; nada da linha (código, marca, categorias, nutrição) entra no cadastro (`quantityOnly`);
  - vínculo vindo da leitura (`leituraId`): a mesma soma, mais o **rótulo lido** (a leitura guardada no servidor,
    não o que a tela manda) e as **fotos do item** acrescentadas sem trocar a capa — a mesma regra do produto novo cujo
    código já existe;
  - produto novo: criado com o item conferido, todas as fotos do item (as escolhidas primeiro; a primeira é a capa) e
    `nomesNota: [descrição]`. Código que já é de um produto → vínculo, com os dados do rótulo; dois produtos novos com
    o mesmo código → um só (somado);
  - ignorado: nada é gravado;
  - cópias das fotos antes; transação com a `versao` de cada produto, até 3 tentativas em conflito ou E11000 (o plano
    é refeito: o produto criado por outro salvamento vira vínculo); apaga o envio, audita `CONCLUIR_NOTA_DESPENSA`
    (contagens e ids) e a tela avisa "Nota concluída: 1 somado(s), 2 novo(s), 1 ignorado(s)".

## Tela

Mesma hierarquia em todas as larguras, centralizada (`max-w-3xl`, `lg:max-w-5xl`). Todo alvo de toque tem no mínimo
44 px no celular (`h-11`, compacto a partir de `md`) e nenhuma ação depende de hover. Animações pelo Framer Motion,
que respeita `prefers-reduced-motion` (`MotionConfig reducedMotion="user"`); indicadores giratórios têm
`motion-reduce:animate-none`.

### Movimento (FOM-4)

Toda entrada, saída e troca de conteúdo anima com o vocabulário e os helpers de `src/components/motion`
(`use-para-atualizar-tema-e-componentes-ui.md`, seção Animações), em 150–300 ms, sem atrasar o toque:

- **Etapas** (`MinhaDespensaScreen`): lista ↔ conferência com `tabSwap` (`PresenceSwap` em `popLayout`: a etapa nova
  já age desde o primeiro quadro; a que sai fica `inert`, por cima, até sumir).
  As duas etapas são colunas `min-h-full` e o contêiner cresce nelas (`flex-1`), para a barra de ações da conferência
  e o FAB da lista continuarem na base. Dentro de cada etapa, carregando → erro → conteúdo com `fadeUp`; o envio
  (`SubmissionDock`) fica montado enquanto a lista aparece (nenhuma animação o desmonta). O FAB entra com `popIn` e
  afunda ao toque (`PRESS_FEEDBACK_CLASS`); o modal do envio é o `ResponsivePanel` (ver abaixo).
- **Painéis e menus:** `ResponsivePanel` desliza de baixo no celular (`sheet` inteiro; `fullscreen` 1 rem, entrada e
  saída simétricas) e faz zoom 95% → 100% na janela a partir de `md`; a saída dura 150 ms e o overlay deixa de
  interceptar toques ao fechar (overlay e painel com `pointer-events: none` por `style` durante a saída). O editor da
  conferência mantém o último item (título e campos, desabilitados) até o fim da saída, com um editor por item (`key`
  pela `chave`). Se a pessoa já levou o foco a outro controle (ex.: a busca) durante a saída, ele fica lá. Os `Select`
  do editor abrem animados; ao fechar, a lista real sai na hora (o próximo campo já responde ao toque) e uma cópia
  inerte anima a saída. O menu Galeria/Câmera e o `ConfirmDialog` animam pelas classes
  dos compartilhados (`tw-animate-css`).
- **Envio** (no modal): "Lendo o envio…" ↔ formulário com `fadeUp`; erro de leitura, avisos, o aviso de atualização
  que falhou, atalhos compactos, resumo do rascunho e as dicas de fotos subindo/envio desatualizado entram e saem com
  `Collapse` (o resumo troca com `TextSwap`); carregando ↔ erro do primeiro carregamento com `fadeUp`.
- **Lista:** carregando/erro/vazio/lista com `fadeUp`; grupos entram e saem com `collapse`; itens com `listItem` (o item
  removido sai animado quando a lista é relida); contadores ("N itens", "Grãos · 4") e a linha "2 pacotes de 5 kg"
  trocam com `TextSwap`; o selo "Em falta" e os chips entram/saem com `popIn`; linha, chips e − / + afundam ao toque
  (`PRESS_FEEDBACK_CLASS`).
- **Busca e filtro:** `usePantryItems` usa `placeholderData: keepPreviousData`. Ao trocar a busca ou as categorias, o
  resultado anterior fica na tela esmaecido (`opacity-60`, `aria-busy`) até o novo chegar; o skeleton fica só na
  primeira carga.
- **Painel do item:** cada − / + pulsa o campo (`usePulse`); "Em falta" entra com `popIn` e a dica/erro da quantidade
  troca com `TextSwap`. Ajustar ou remover que falha (exceto 404) treme as ações do rodapé (`useShake`); na remoção, a
  confirmação fecha antes. O 404 continua fechando o painel. Sucesso: toast e o painel fecha animado.
- **Depara (FOM-10):** "Itens da nota" entra pela mesma troca de etapa da conferência; os itens com `listItem`, o
  conteúdo de cada item (seletor ↔ produto novo ↔ ignorado) com `PresenceSwap`, o aviso do vínculo e a quantidade
  com `Collapse`, o estado da leitura do produto novo (lendo, pronto, vazio, erro) com `PresenceSwap` dentro de um
  `aria-live="polite"`, o resumo com `TextSwap` no `role="status"` e o selo "Capa" da galeria com `popIn`. Concluir
  que falha treme a barra. Com movimento reduzido, tudo na hora.
- **Conferência:** avisos do cartão e do editor (fora da nota, "Será somado a…", divergência, pendências) e "Complete
  os itens destacados" com `Collapse`; o resumo do topo troca com `TextSwap` dentro do `role="status"`; fotos da
  embalagem trocam de posição com animação de layout (`layout="position"`) e o selo "Capa" entra com `popIn`; linhas
  extras de nutrição só animam a entrada (a chave é a posição; uma saída animaria a última linha). Salvar que falha
  treme a barra de ações.
- **Informações nutricionais** (painel do item e editor): `AnimatedDetails`, o conteúdo cresce ao abrir e encolhe ao
  fechar antes de o `<details>` fechar; enquanto encolhe, os campos ficam `inert` (Tab segue para depois da seção).
  Teclado e estado acessível continuam nativos; com movimento reduzido, na hora.
- **Linha saindo da lista** (busca, filtro, remoção): continua só para a animação, `inert` e com o botão desativado
  (não abre o painel de um item que já saiu).
- **Aba do agente:** carregando/erro/formulário com `fadeUp`; aviso de modalidade desconhecida e erros de campo com
  `Collapse`.
- **Movimento reduzido:** nada desliza, escala nem atrasa; trocas e blocos aparecem na hora e as entradas/saídas CSS
  ficam desligadas pela regra global do `globals.css`.

### Envio (`SubmissionDock` → `SubmissionComposer` → `SubmissionForm`, FOM-12)

- **A tela começa pelo cabeçalho "Minha despensa" e pela lista** ("Itens", busca e chips). O envio não fica mais na
  tela: ele abre num **modal** pelo **FAB** (`SubmissionFab`), um botão redondo de 56 px na cor primária com `+`
  ("Adicionar à despensa", `aria-haspopup="dialog"`, `aria-expanded`).
- **Onde fica o FAB (`SubmissionDock`, `SUBMISSION_DOCK_CLASS`):** no fim da etapa da lista, que é uma coluna com a
  altura útil (`LIST_CONTAINER_CLASS`: `min-h-full flex-1`), empurrado para a base (`mt-auto`) e preso a ela ao rolar
  (`sticky bottom-4`), alinhado à direita (no celular, o canto inferior direito; a partir de `lg`, a borda direita da
  coluna centralizada). **Não é `fixed`**: o `motion.main` da casca anima com `transform`, que prende um `fixed` ao
  `main`. A área segura (barra de gestos e laterais) já vem do padding da casca (`SAFE_AREA_PADDING`) e não é somada
  de novo. O dock ocupa altura própria no fim: com a lista longa, rolando até o fim, o último item fica acima do FAB;
  só o botão recebe toque (`pointer-events-none` no dock).
- **Indicador do FAB** (`submissionFabState`, puro): lendo → selo girando (parado com movimento reduzido) e o rótulo
  "Adicionar à despensa (lendo o envio)"; rascunho com texto ou fotos, fotos subindo, erro ou "nenhum item" → um
  ponto e "Adicionar à despensa (envio em andamento)". Um rascunho carregado com conteúdo deixa o modal fechado e o
  ponto no FAB.
- **O estado do envio fica fora do modal:** o `SubmissionComposer` (texto, `expanded`, fila de fotos, ler e descartar)
  continua montado com o modal fechado e desenha o FAB e o painel; só o `SubmissionForm` (a apresentação) fica dentro
  do painel. Fechar o modal (X, toque fora, Esc ou o **voltar** do aparelho) não perde o texto nem as fotos, e os
  uploads continuam. A busca e os chips da lista também ficam. O foco volta ao FAB; ao abrir, o foco vai ao X (não ao
  campo, que expandiria e abriria o teclado).
- **Voltar (`useCloseOnBack`, `src/hooks/`):** aberto, o modal empilha uma entrada no histórico (mesmo endereço, o
  `history.state` do Next preservado, com uma marca); o voltar a tira e fecha o modal. Fechado por outro caminho, a
  entrada é consumida com `history.back()`, só se ainda for a do topo (nunca desfaz uma navegação). Empilha na volta
  seguinte do loop, para o Strict Mode (montar, limpar, montar) não empilhar e voltar. O histórico tem uma
  entrada só, a do modal: com a confirmação "Descartar o envio?" aberta, o voltar fecha só ela (o formulário e o
  rascunho ficam) e a entrada volta, então o segundo voltar fecha o modal; com o descarte pendente, o voltar não fecha
  nada (a mesma trava do `ConfirmDialog`) e a entrada também volta. Se a lista sai (conferência) com os dois abertos,
  a única entrada é consumida, sem entrada órfã. A proteção só é rearmada quando o voltar chega à entrada de baixo
  (marcada ao abrir); um salto pelo menu do histórico para outra rota segue sem escrever no histórico (o Avançar
  continua levando à despensa).
- **Carregando ou falha no primeiro carregamento:** o FAB aparece e o modal mostra o skeleton ou "Não foi possível
  carregar o envio" com "Tentar novamente". O aviso "Não foi possível atualizar o envio. O que você digitou continua
  aqui." (atualização em segundo plano que falhou) fica no topo do modal.
- **Modal:** `ResponsivePanel` `sheet` (painel de baixo no celular, janela a partir de `md`), título "Adicionar à
  despensa". Os avisos (erro de leitura, nenhum item, agente indisponível) são caixas arredondadas no corpo.
- **Fechado (FOM-10; um por linha desde a FOM-12):** o campo "O que você comprou?" (uma linha) e **dois botões com a
  mesma proeminência**, **um embaixo do outro na largura toda** (`COMPOSER_PHOTO_ACTIONS_CLASS`) e 44 px:
  **"Adicionar produto"** (`Package`) e **"Enviar nota"** (`ReceiptText`). Cada um
  abre um menu com **Galeria** e **Câmera** (a do aparelho, `capture="environment"`: a permissão é do sistema e a
  Galeria funciona sem ela); a foto escolhida já sobe (produto ou nota) e o envio expande. Não há mais "Nota fiscal",
  "Embalagem" nem "Escaneador". **Um envio é de um produto ou de uma nota:** com fotos de um tipo, o outro botão fica
  desabilitado com o aviso "Um envio é de um produto ou de uma nota. Leia ou descarte este envio para trocar."
  (`aria-describedby`). Com conteúdo, o fechado mostra o resumo "Rascunho: 2 fotos · texto" (e "· N fotos enviando"
  durante o upload).
- **Expande no lugar** ao tocar no campo, digitar ou adicionar uma foto: texto (até 4.000 caracteres), as seções
  **"Produto"** ("Frente, verso, rótulo ou o código de barras de UM produto (até 8 fotos). Já cadastrado pelo código,
  soma 1 na despensa.") e **"Nota fiscal"** — sem fotos, as duas; com fotos, só a do tipo do envio, com o aviso acima —,
  "Descartar envio" (confirmação "Descartar o envio?") e "Ler com IA" (largura toda no celular) no **rodapé fixo do
  painel**, sempre visíveis enquanto o corpo rola. Não há mais "Fechar" interno (o X do modal fecha). Fechar o modal
  **sem conteúdo** recolhe: a próxima abertura mostra o campo e os dois botões; com conteúdo, continua expandido. O
  texto sozinho segue o caminho de antes até a conferência; junto de fotos, vale como instrução extra para a IA.
- **Ao carregar:** o envio fica expandido só se o rascunho já tem texto ou fotos (`draftHasContent`); rascunho vazio
  (por exemplo, de outra aba) fica fechado. O modal sempre começa fechado.
- **Lendo:** "Ler com IA" mantém o modal aberto, que vira "Lendo o envio… isso pode levar alguns segundos."; a pessoa
  pode fechar (a leitura continua e o FAB mostra que está lendo) e a lista continua utilizável.
- **Fim da leitura com o modal aberto:** conferência ou depara → a tela troca de etapa e o modal fecha junto (o dock lê
  `useIsPresent()` da etapa que sai: o modal não fica por cima da conferência); **gravado direto** (o envio some) → o
  modal fecha (`closeAfterRead`, puro); erro ou nenhum item → o modal continua com o aviso. Só conta a leitura
  **aceita pelo servidor** (o envio em `processando`): um "Ler com IA" cujo pedido falha (sem rede) num envio só de
  texto deixa o envio nulo, mas o modal continua aberto com o texto pronto para tentar de novo.
- **Gravado direto:** o envio some, os avisos "<nome>: +1 <embalagem> na despensa" (e o das fotos acima do teto) saem
  e a lista é relida (ver "Adicionar produto").
- **Erro:** caixa "Não foi possível ler o envio." com "Tentar novamente"; texto e fotos ficam. **Nenhum item** e
  **agente indisponível** aparecem como aviso no topo do envio (indisponível: o FAB abre o modal, com campo e botões
  desabilitados).
- **Fotos subindo:** cada miniatura mostra o percentual real (`onUploadProgress` do axios, repassado por
  `useAddPantryPhoto({ onProgress })`). As fotos de produto passam antes pelo leitor de código de barras (até ~2 s por
  foto). Continuam os bloqueios e as mensagens de hoje.

### Conferência (`ReviewPanel`)

- Com o envio em `conferencia`, a tela mostra **só** a conferência (sem cabeçalho da página, envio ou lista); a lista
  volta ao salvar ou descartar.
- Topo: "Conferência", a descrição e o resumo "N itens · M incompletos" (sem pendências, só "N itens"; singular
  "1 item", "1 incompleto").
- **Cartões resumidos** (`ReviewItemCard`): capa ou ícone, nome, embalagens × conteúdo ("2 caixas de 1 kg"), marca, "Não está na nota", "Será
  somado a…", o aviso de código com outra embalagem e os problemas do item incompleto (destacado). Em `lg`, duas colunas.
- **Campos da embalagem na edição:** "Embalagens" (a quantidade), "Tipo de embalagem" (lista), "Conteúdo de cada
  embalagem" (valor) e "Unidade do conteúdo" (com "Sem conteúdo", que limpa o valor).
- **Ordem:** incompletos primeiro, calculada uma única vez ao abrir (`reviewDisplayOrder`); editar não reordena. Os
  rascunhos continuam na ordem da IA: o aviso de soma e o corpo do salvar não mudam com a ordem da tela.
- **Edição completa** (`ReviewItemSheet`): tela cheia no celular, janela a partir de `md`, com todos os campos
  (inclusive "Validade", `type="date"`; no produto novo do depara, também "Nome na nota", só de leitura), as
  "Informações nutricionais" recolhidas e as fotos (Usar/Tirar e Capa). Cada mudança vale na hora; "Concluir" só
  volta, e "Remover da conferência" (no depara, "Desfazer produto novo") fica no rodapé do painel.
- **Barra de ações** (`ReviewActionBar`): "Cancelar" (confirmação "Descartar a conferência?") e "Salvar na despensa"
  ("Salvando…"), presa à base da área que rola (`sticky bottom-0`, depois do último cartão, então não o cobre).
  Salvar só libera sem incompletos; com pendências, a barra mostra "Complete os itens destacados para salvar.". A área
  segura já vem do padding da casca (`SAFE_AREA_PADDING` do `AppShell`) e não é somada de novo. A conferência
  preenche a altura útil (`min-h-full` + `flex-1`) e a barra tem `mt-auto`: com poucos itens ela fica na base da tela.
- **Pendências de um item** (`reviewDraftIssues`, fonte única do destaque do cartão, do editor, do resumo e do
  salvar): nome, embalagens maior que zero, tipo de embalagem, conteúdo completo ("Informe o valor e a unidade do
  conteúdo") e maior que zero, e qualquer outro campo que o schema do salvar recusa, com a
  mensagem do campo (ex.: "Revise as categorias (até 20, com até 40 caracteres cada)").
- **Foco:** fechar a edição (Concluir, Fechar, Esc) devolve o foco ao cartão tocado, guardado no próprio clique (sem
  depender de o navegador tê-lo focado, como no Safari); se o item saiu da conferência, o foco vai para a conferência,
  mesmo com o cartão ainda na página durante a animação de saída. Os campos da edição (texto, números, tipo, unidade do conteúdo,
  categorias e o "X" das categorias) e as opções das listas abertas (tipo, unidade e sugestões de categoria) têm 44 px no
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
- **Linha:** a linha inteira é o alvo de toque ("Abrir <nome>"), com a miniatura (a **capa** marcada), nome,
  embalagens × conteúdo ("2 pacotes de 5 kg") e marca.
- **Painel do item** (`PantryItemSheet`): painel inferior no celular, janela a partir de `md`. Detalhes só de leitura
  (capa, a galeria com duas ou mais fotos, "Embalagem" — "pacote de 5 kg" —, marca, "Validade" — "31/03/2027" —,
  "Nome na nota" — o mais recente —, categorias, código de barras e "Informações nutricionais" recolhidas, só quando
  há dados), a quantidade de embalagens ("Quantidade (pacotes)") com − / + (passo de 1
  embalagem; o − para em 0, o campo aceita
  qualquer valor ≥ 0), "Salvar" (habilitado só com valor válido e diferente do atual) e "Remover" com a confirmação
  "Remover <nome> da sua despensa?". Cada abertura monta um painel novo: fechar sem salvar descarta a mudança. Resposta
  404 (item removido em outra aba) fecha o painel e relê a lista. O selo "Em falta" do painel acompanha a quantidade
  em edição. O passo nunca inverte o sentido (como `addQuantity`: se o arredondamento levaria o + a um valor menor ou
  igual, fica o resultado exato). Fechar devolve o foco à linha tocada (guardada no clique); se o item saiu (removido
  ou 404), ao título "Itens", mesmo que a linha ainda esteja na página até a lista ser relida.
- **Foto do item no painel** (`PantryItemPhotoButton`, FOM-11): a capa (ou o ícone de embalagem, sem foto) é um
  botão de 80 px com um selo de câmera no canto, rótulo "Trocar foto do produto" (com foto) ou "Adicionar foto do
  produto" (sem foto). Tocar abre o menu Galeria / Câmera — o mesmo `usePhotoInputs` do envio (a Câmera é o
  `<input capture="environment">` do aparelho desde a FOM-10), com a Galeria limitada a **uma** foto
  (`multiple: false`). Com foto, o menu tem também "Remover foto", que pede "Remover esta foto de
  <nome>?".
  - Só JPG, PNG e WEBP (`PANTRY_ITEM_PHOTO_MIME_TYPES`, na tela e no servidor): HEIC não é mostrado pelo Chrome e a
    capa viraria o ícone de embalagem. HEIC escolhido é recusado antes do envio com "<arquivo>: Formato não aceito
    para a foto do produto. Use JPG, PNG ou WEBP." e a capa atual fica; sem `image/heic` no `accept`, o iOS converte a
    foto da galeria para JPEG. O tamanho segue o limite do envio (10 MB).
  - A foto escolhida vai para `POST /api/despensa/itens/{id}/fotos` e entra **na frente** como a capa
    (`prependAsCover`); as anteriores continuam guardadas, até 12 (a 13ª: 400 `PHOTO_LIMIT`, "O produto já tem 12
    fotos. Remova uma antes de adicionar outra."). Remover apaga a capa (`removePhoto`: a próxima vira a capa; sem
    nenhuma, volta o ícone). As duas gravam só sobre a `versao` lida (outra gravação no meio: 409 `PANTRY_CHANGED`). O
    painel aberto mostra o item devolvido na hora (`onItemChange` no `PantryList`, sem trocar a sessão do painel: a
    quantidade em edição fica) e a lista é relida. Antes de reler, o item devolvido já entra nas listas em cache
    (`setQueriesData`): um painel aberto entre a resposta e a releitura copia a linha com a capa nova. Uma resposta
    só substitui a cópia em cache (e a do painel aberto) quando a `versao` dela (exposta no DTO; item antigo sem
    ela = 0) não é menor (`newerPantryItem`; o `updatedAt` pode empatar no mesmo milissegundo): a foto gravada antes de um ajuste de quantidade já relido não desfaz o ajuste. Ao abrir um
    item, o painel copia a versão mais recente dele entre a linha tocada e todas as listas em cache
    (`latestPantryItem`), porque a linha pode ser provisória (`keepPreviousData` enquanto um filtro novo carrega) e
    não recebe essas atualizações. Avisos "Foto atualizada" e "Foto removida".
  - O `onItemChange` do envio fica nas opções da mutation (chave `pantryItemPhotoMutationKey`), não no `mutate`:
    fechar o painel no meio do envio e reabrir o item mostra o envio em andamento (`useMutationState` pelo id do
    item: indicador por cima da capa e botão desativado) e a capa nova chega ao painel reaberto.
  - Enquanto envia, a capa atual continua, com o percentual (ou o giro, parado com movimento reduzido) por cima, e o
    botão fica desativado (`aria-busy`); um segundo arquivo entregue no mesmo toque (ou no painel reaberto) é
    ignorado. Falha mantém a capa, avisa (toast) e mostra **dentro do painel**, ao lado da capa, a mensagem
    (`role="alert"`) com o botão "Tentar de novo", que reenvia o mesmo arquivo e é alcançável pelo teclado (o foco do
    painel modal não chega ao toast). Cancelar a Galeria ou a Câmera não envia nem avisa.
  - 404 do item (removido em outra aba) fecha o painel e relê a lista, como no ajuste; 404 `PHOTO_NOT_FOUND` (a foto
    já tinha saído) só avisa.
  - No servidor, a foto nova e a remoção sobem a `versao` do item (um salvamento da conferência que somava sobre a
    versão lida refaz o plano e não perde a foto); a chave segue `itemPhotoKey` (`…/itens/<itemId>/<fotoId>-<token>.<ext>`).
    A chave é **reservada** na lixeira antes do upload (`reservePhotoKey`, com `liberarEm` = agora + 1 h e o token
    `reserva` do envio) e a reserva sai na MESMA transação que grava a foto no item, só se ainda for daquele envio: se
    o banco falha depois do upload (resultado incerto), a chave continua registrada e a rotina diária a apaga depois do
    prazo; uma foto gravada nunca fica na lixeira. A limpeza **reivindica** cada reserva (zera o token numa escrita
    condicionada ao token lido) antes de apagar o objeto: se o envio já gravou a capa, a reivindicação falha e nada
    é apagado; se a rotina reivindicou primeiro (upload além do prazo), a capa não é gravada e o envio responde 409
    `PHOTO_UPLOAD_EXPIRED` ("A foto demorou demais para subir. Tente de novo."). Nesse caso o envio registra a chave
    de novo na lixeira e tenta apagar na hora, porque a rotina pode ter apagado a chave antes de o upload criar o
    objeto. Falha do Storage na limpeza deixa a linha (já reivindicada) para a próxima rodada. Depois de o Storage
    confirmar, a limpeza tira só a linha que processou (pelo `_id`), nunca as outras da mesma chave: o registro novo de
    um upload expirado continua até a própria exclusão dar certo. Falha no
    upload ou item removido no meio (gravação recusada, 404) apaga a foto na hora. A remoção registra a chave na
    lixeira na mesma transação e depois apaga do Storage. Auditoria `ADICIONAR_FOTO_DESPENSA` e
    `REMOVER_FOTO_DESPENSA` só com a contagem de fotos antes e depois.
- **Galeria do produto** (`PantryItemGallery`, FOM-10): com duas ou mais fotos, uma faixa rolável abaixo da capa com
  **todas** as fotos (80 px); a capa tem a borda em destaque e o selo "Capa" (`popIn`) e as outras, "Usar como capa"
  (44 px, rótulo "Usar Foto N de <nome> como capa"). Tocar grava `PUT /api/despensa/itens/{id}/capa` (`{ fotoId }`,
  só sobre a `versao` lida, auditoria `DEFINIR_CAPA_DESPENSA`), avisa "Capa atualizada" e o painel e a lista mostram a
  capa nova na hora (o mesmo `onItemChange` e o cache por `versao` da foto do item). 404 do item fecha o painel;
  `PHOTO_NOT_FOUND` só avisa. Adicionar outra foto é o botão da capa (FOM-11).
- Estados: skeleton com o formato de grupos e linhas, "Não foi possível carregar a sua despensa" com tentar de novo,
  "Sua despensa está vazia" ("Toque no botão + para fazer o primeiro envio: descreva os itens ou fotografe um produto
  ou a nota fiscal.") e "Nenhum item encontrado" (com busca ou filtro).

### Pendências de conferência visual (FOM-2)

O ambiente de testes não mede layout. Ficam **abertas** até serem conferidas na tela renderizada:

- ausência de rolagem horizontal e elementos cortados em 360, 390 e 430 px, e conferir em ~768 px e ≥ 1024 px;
- busca e chips presos logo abaixo do cabeçalho móvel, sem cobrir nem ficar por baixo dele;
- barra da conferência encostada na base, acima da barra de gestos no app instalado, sem cobrir o último cartão,
  com lista curta (1 item ou nenhum) e longa;
- modos Claro e Escuro e movimento reduzido;
- menu Galeria/Câmera abrindo o seletor de arquivos no Safari do iOS (chamada dentro do gesto, no `onSelect`);
- (FOM-3) os quatro campos da embalagem na edição da conferência em 360 px e em tela larga, o aviso de código com
  outra embalagem e textos longos como "2 porções a granel de 1,234 kg · Marca" na linha e no cartão, nos modos Claro
  e Escuro.
- (FOM-4) movimento no navegador, no celular e no desktop, com movimento reduzido ligado e desligado (preset do
  DevTools): painel do item e editor da conferência entrando/saindo sem corte nem "pulo" (inclusive a barra da
  conferência na base depois da troca de etapa), menu Galeria/Câmera, troca envio → conferência → lista, busca/filtro
  com o resultado anterior esmaecido, grupos e itens entrando/saindo, item removido saindo, tremida das ações na
  falha, fotos da conferência trocando de posição sem distorcer a imagem; e as telas fora da despensa que passaram a
  animar pelo `tw-animate-css` (Integrações, Perfis/usuários, Termos, Landing e Auditoria: diálogos, selects,
  popovers, tooltips e menus), nos modos Claro e Escuro.
- (FOM-11, foto do item) o selo de câmera no canto da capa (sem ser cortado pelo painel) e a camada de envio com o
  percentual sobre a capa de 80 px, em 360, 390 e ≥ 1024 px, nos modos Claro e Escuro; o menu Galeria / Câmera /
  Remover foto ancorado na capa; o anel de foco do botão ao abrir o painel pelo teclado (o botão passou a ser o
  primeiro controlável do painel); a troca da capa e a volta ao ícone com e sem movimento reduzido; a Galeria do
  iOS/Safari e a câmera abertas pelo menu; uma foto HEIC da galeria do iPhone chegando como JPEG (sem `image/heic` no
  `accept`); o aviso de falha com "Tentar de novo" ao lado da capa sem cortar o texto em 360 px.
- (FOM-10) **no celular (prévia)**: os botões "Adicionar produto" e "Enviar nota" lado a lado em 360 e 430 px sem
  cortar o texto, e o aviso do tipo do envio; a Câmera nativa abrindo na traseira pelo menu (Android/Chrome e
  iOS/Safari) e a Galeria funcionando com a permissão de câmera negada; a leitura do código de barras na foto: uma
  embalagem com código (Android nativo e iOS ponyfill), uma foto só do rótulo e uma foto só do código de um produto já
  cadastrado (grava direto, aviso "+1"); uma foto HEIC no iOS (o navegador decodifica?) e no Chrome (fica a leitura da
  IA); uma nota real com produto novo no depara (seletor com capa e busca por código, "Criar produto novo", foto, "Ler
  com IA", "Conferir produto", Concluir); a galeria da ficha com várias fotos e a troca de capa; tudo nos modos Claro e
  Escuro, em 360/430 px e ≥ 1024 px, e com movimento reduzido.
- (FOM-12) o FAB no canto inferior direito em 360, 390 e 430 px, em ~768 px e ≥ 1024 px (borda da coluna), com a
  lista curta (na base da tela) e longa (preso ao rolar; no fim, o último item acima dele), sem cobrir a barra de
  gestos no app instalado nem disputar com os toasts da base; o modal como painel de baixo no celular com o teclado
  aberto (campo de 4 linhas, rodapé com "Ler com IA" visível) e como janela no desktop; os dois botões um por linha;
  o menu Galeria/Câmera dentro do modal no Safari do iOS e no Chrome do Android; o voltar do Android (navegador e PWA)
  fechando só o modal; o indicador do FAB (lendo e ponto); modos Claro e Escuro e movimento reduzido.

## Regras de soma (`planMerge`)

A soma é de **embalagens**; o conteúdo é atributo da embalagem e não é somado (exceto a granel).

1. **Mesmo código de barras nos dois:** mesmo produto, mesmo com nomes diferentes (o código tem prioridade sobre o
   nome). Soma as embalagens; tipo e conteúdo do destino prevalecem (só um conteúdo vazio é preenchido). Tipo ou
   conteúdo diferentes marcam `divergente` (aviso na conferência), sem sobrescrever o cadastro.
2. **Códigos diferentes nos dois:** nada soma, cria outro item.
3. **Sem código em algum dos lados:** soma só com o mesmo nome normalizado (de qualquer marca) **e** a mesma embalagem
   (`samePackaging`: mesmo tipo e conteúdo equivalente — os dois vazios, ou da mesma família e iguais depois da
   conversão: 1000 g = 1 kg, 1000 ml = 1 L). "Arroz 1 kg" e "Arroz 5 kg", "pacote" e "saco", ou conteúdo vazio e
   preenchido viram itens separados. Se somar e só um tiver código, o resultado fica com o código. A identidade usa
   só campos estáveis (tipo e conteúdo), nunca a quantidade.
4. **Granel:** dois itens a granel (mesmo nome, ou mesmo código) com conteúdo da mesma família somam o **conteúdo
   total** numa porção (1,2 kg + 800 g = 1 porção a granel de 2 kg, na unidade do destino); em falta, fica só o novo.
5. Famílias do conteúdo: mg↔g↔kg, ml↔L e `unidade` só com `unidade`. A conversão aplica a razão entre os fatores (o
   passo intermediário não estoura). O ruído de ponto flutuante sai por 15 dígitos significativos (o limite de um
   double), nunca por casas decimais fixas: qualquer reposição positiva continua positiva, e a soma (`addQuantity`)
   nunca grava menos do que o saldo anterior nem descarta um incremento representável. O arredondamento nunca
   transforma um valor finito em infinito, e uma soma que passa do maior número finito não é gravada (400
   `QUANTITY_OVERFLOW`). A tela mostra até 3 casas e "< 0,001" abaixo disso.
6. Os dados do destino ficam. Só os campos vazios (marca, código, conteúdo, validade, cada campo nutricional) são
   preenchidos. Categorias, linhas extras, nomes da nota e fotos novas são acrescentados (as fotos sem trocar a capa,
   até 12). A exceção é o "Adicionar produto" gravado direto, em que o rótulo sobrescreve (ver "Adicionar produto").
7. Itens do mesmo envio são processados em ordem e somam entre si.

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
  - cada item vem como `quantidade` (número de embalagens), `embalagem` (tipo da lista) e `conteudoValor` +
    `conteudoUnidade` (o que cabe em UMA embalagem); nunca converte para a medida total ("2 pacotes de arroz 5 kg" =
    2, pacote, 5 kg; "1 caixa de 20 mg" = 1, caixa, 20 mg; "1 dúzia de ovos" = 1, bandeja, 12 unidade; vendido por
    peso = 1, granel, 1,234 kg; sem peso nem volume = conteúdo null);
  - a nota fiscal é a fonte de verdade para nome e número de embalagens; as fotos de embalagem só completam os outros
    campos (inclusive tipo e conteúdo quando a nota não os traz); o texto não muda o que veio da nota;
  - `validade` ("AAAA-MM-DD"; só mês e ano: o último dia do mês) e `codigoBarras` só quando legível por inteiro;
  - **por tipo do envio (FOM-10, `buildPantryInstructions(extra, modo)`):** `produto` pede **no máximo UM item** com
    todas as fotos, o rótulo inteiro e `quantidade` 1 (salvo o texto); só o código legível → `{"itens": []}`. `nota`
    pede um item por linha de produto, na ordem, com a linha impressa (`descricaoNota`, `codigoNota`,
    `quantidadeNota`, `unidadeNota`, `valorTotal`) e o nome curto e genérico em `nome`; descontos, totais, impostos e
    pagamento ficam de fora. `texto`: as regras de sempre. O produto novo de um item da nota leva a linha no prompt
    ("Este produto aparece na nota fiscal como \"…\". Use o nome lido no rótulo.");
  - nada é inventado;
  - entram as categorias e os nomes que a pessoa já usa, com a embalagem de cada um ("Arroz branco (pacote de 5 kg)"),
    para repetir nome e embalagem e a soma funcionar (até 300 itens, os mais recentes).
- **Resposta:** JSON `{ itens }` validado por Zod e convertido em itens da conferência (`readAgentAnswer`) ou, na nota,
  em itens da nota com a linha impressa (`readNotaAnswer`: sem descrição, vale o nome; números fora do formato viram
  `null`; sem fotos). Ids de foto que não são de embalagem deste envio são descartados. Conteúdo pela metade (só valor
  ou só unidade) vira vazio, para a pessoa completar na conferência; validade fora de `AAAA-MM-DD` (ou inválida) vira
  `null`. Tipo fora da lista, o formato antigo (`unidade`) ou qualquer outro desvio conta como falha de leitura.
- O teste do hub "Agentes" (`aiAgentsTester`) confere a disponibilidade e o catálogo, sem gerar nada.

## Rotas

Todas com `withAuthRoute({ permission: "pantry.use" })` (a do agente, `integrations.*`), payload validado por Zod e o
filtro pela dona da sessão: item ou envio de outra pessoa responde 404.

| Método | Caminho | Uso |
| --- | --- | --- |
| `GET` | `/api/despensa/itens?busca=&categorias=&codigo=` | Lista da pessoa (`codigo`: o item com esse código de barras, no máximo um) |
| `PATCH`, `DELETE` | `/api/despensa/itens/{id}` | Ajustar a quantidade de embalagens (`{ quantidadeEmbalagens ≥ 0 }`; `{ quantidade }` antigo: 409), remover |
| `POST` | `/api/despensa/itens/{id}/fotos` | Foto nova do item (multipart `foto`), vira a capa (FOM-11); 13ª foto: 400 `PHOTO_LIMIT` |
| `GET`, `DELETE` | `/api/despensa/itens/{id}/fotos/{fotoId}` | Ver, remover a foto do item (remover: a próxima vira a capa; foto que não está no item: 404 `PHOTO_NOT_FOUND`) |
| `PUT` | `/api/despensa/itens/{id}/capa` | Escolher a capa (`{ fotoId }`; foto que não está no item: 404 `PHOTO_NOT_FOUND`) (FOM-10) |
| `GET` | `/api/despensa/categorias` | Categorias já usadas |
| `GET`, `POST`, `DELETE` | `/api/despensa/envio` | Envio aberto (`null` sem envio); obter ou criar o rascunho da fila de fotos; cancelar (`?id=&revisao=`) |
| `POST` | `/api/despensa/envio/fotos` | Adicionar uma foto (`foto`, `tipo`, `envioId`; opcionais `codigos` e `itemNota`); tipo misturado: 409 `SUBMISSION_KIND_MISMATCH` |
| `GET`, `DELETE` | `/api/despensa/envio/fotos/{fotoId}` | Ver, remover a foto do envio (a do produto novo do depara, só no depara aberto) |
| `POST` | `/api/despensa/envio/ler` | Pedir a leitura do envio mostrado (`{ texto, id, revisao }`, 202; mudou: 409) |
| `POST` | `/api/despensa/envio/salvar` | Salvar a conferência (`{ id, revisao, itens }`) |
| `GET` | `/api/despensa/envio/gravado?id=` | Confirmação do "Adicionar produto" gravado direto (`{ id, status: "gravado", itemId, embalagens, fotosDescartadas }` ou `null`), para a tela sem Pusher (FOM-10) |
| `POST` | `/api/despensa/envio/depara/ler` | Ler o produto novo de um item da nota (`{ id, revisao, chave }`, 202; sem foto: 400 `DEPARA_PHOTO_REQUIRED`) (FOM-10) |
| `POST` | `/api/despensa/envio/depara/concluir` | Concluir o depara (`{ id, revisao, linhas: [{ chave, destino }] }`) (FOM-10) |
| `GET` | `/api/despensa/agente/disponibilidade` | `{ disponivel }` para a tela |
| `GET`, `PUT` | `/api/despensa/agente` | Configuração do agente |

Saíram na FOM-10: `POST /api/despensa/itens/{id}/adicionar`, `DELETE /api/despensa/envio/escaneado`,
`GET /api/despensa/camera` e `GET`/`PUT /api/despensa/camera/configuracao`. A configuração antiga "Câmera da foto"
(`ai_feature_settings`, chave `camera-visao`) fica no banco sem uso.

## Testes

- `__tests__/features/`:
  - `despensa-merge.test.ts`: regras de soma (código, embalagem equivalente, granel, identidade sem a quantidade);
  - `despensa-rules.test.ts`: conteúdo e exibição das embalagens, formato antigo, passo do − / +, normalização,
    schemas e busca com `(`/`[`;
  - `despensa-migration.test.ts`: migração FOM-3 (conversão, idempotência, repetidos, grupo já mesclado e ajuste
    no meio, soma não finita, auditoria pendente e retomada, contagem acumulada, propostas, índices e falha no boot);
  - `despensa-photo-cover-migration.test.ts`: migração FOM-10 (capa na primeira foto, uma capa só, nomes da nota,
    campos do escaneador tirados, segunda execução sem escrita, foto/capa/envio gravados por outra instância entre a
    leitura e a escrita sem ser desfeitos e a falha que derruba a subida);
  - `despensa-grouping.test.ts`: agrupamento da lista;
  - `despensa-agent.test.ts`: prompt (inclusive as instruções por tipo e a linha da nota no produto novo), resposta
    (validade, itens da nota) e modalidade;
  - `despensa-reader.test.ts`: arquivos, `endUser`, reserva e formato;
  - `despensa-barcode.test.ts`: `validGtin` (EAN-8/13, UPC-A/E, GTIN-14, verificador errado), os códigos aceitos e
    `detectPhotoCodes` com decodificador falso (ordem das versões, para no primeiro, falha segue, tempo, HEIC → `[]`);
  - `despensa-product-reading.test.ts`: código + rótulo, só código, só rótulo, nada, códigos divergentes, código da IA
    só com verificador certo, itens juntados, `decideProductSave` e `applyProductReading` (+1, granel, rótulo campo a
    campo, categorias, embalagem e código mantidos, fotos com a capa preservada e o teto);
  - `despensa-photos-cover.test.ts`: uma capa só, acrescentar sem trocar a capa, teto, `setCover`, capa nova na
    frente e remover a capa;
  - `despensa-depara.test.ts`: similaridade com descrições reais de nota (LEITE INT → Leite integral, LEITE DESN ≠
    integral, LEITE COND, FEIJAO CARIOCA, ARROZ pelo nome da IA, SAB LIQ vazio, "SAL" ≠ "salsicha", código vence nome,
    nome da nota vence nome, empate alfabético, marca desempata, GTIN divergente afastando o mesmo nome em outro tamanho
    e código interno do varejista sem efeito, os dois campos com GTINs conflitantes deixando em branco e com o mesmo
    GTIN casando) e o filtro do seletor (inclusive o Code-128 com letras);
  - `despensa-submissions.test.ts`: fotos, leitura, parada, cancelar e salvar (inclusive o mesmo código em dois
    salvamentos e o E11000 que refaz o plano) e a FOM-10: tipo misturado 409, teto de 8 fotos, códigos guardados e
    validados, gravar direto (+1, rótulo, foto acrescentada com a capa, envio apagado, auditoria, evento "gravado"),
    só o código, teto de 12 fotos, conflito de `versao`, código novo e sem nome na conferência, códigos divergentes,
    código da IA, nota indo para o depara e salvar recusado no envio de nota; produto antigo com 13 fotos (capa na
    última) somado sem perder nenhuma, a IA falhando com o código lido (grava direto / conferência; sem código, erro),
    a confirmação consultável do gravado, a leitura começada no meio do upload e dois uploads no teto de 8;
  - `despensa-depara-save.test.ts`: foto do produto novo só no depara, vínculo (soma e nome da nota), produto novo
    (foto obrigatória, capa, nome da nota), ignorado, indeciso e repetido, dois itens no mesmo produto, código já
    cadastrado e dois novos com o mesmo código, E11000 refeito, produto que saiu (404), outra revisão (409) e a leitura
    por item (nome do rótulo e quantidade da nota, código cadastrado → vínculo, a IA falhando com e sem código, parada
    vira erro e tentativa vencida não grava), o vínculo vindo da leitura levando rótulo e fotos até a gravação, fotos
    trocadas depois da leitura (409 `DEPARA_READING_STALE` até ler de novo), leitura refeita das mesmas fotos recusando
    o produto da leitura antiga, o vínculo da leitura recusado para outro produto ou para um produto que trocou de
    código (409 `DEPARA_READING_MISMATCH`) e o teto de 8 na escrita;
  - `despensa-ownership.test.ts`: isolamento entre contas, 404, 403, auditoria e o payload antigo do ajuste (409),
    inclusive a busca por código, a capa e o depara de outra pessoa (404) e a troca de capa da dona;
  - `despensa-permission.test.ts`: migração única e seed;
  - `despensa-item-photos.test.ts`: foto do item (capa nova na frente, `versao`, chave, reserva tirada ao gravar,
    auditoria só com contagens, triagem 400 sem Storage, HEIC recusado, teto de 12, item removido no meio apagando a
    foto, banco falhando depois do upload com a reserva apagada só depois do prazo, a disputa entre a rotina e o envio
    nos dois sentidos (rotina primeiro: 409 sem capa; envio primeiro: nada apagado), o objeto criado só depois de a
    rotina terminar (apagado pelo novo registro do 409), a limpeza antiga pausada entre o Storage e o Mongo sem tirar
    esse registro novo e o Storage falhando na limpeza, falha no upload, remover pela lixeira, única foto,
    `PHOTO_NOT_FOUND`, item de outra pessoa 404, as rotas sem `pantry.use` 403 e o teto conferido de novo na
    transação quando outra foto completa 12 durante o upload).
- `__tests__/components/`:
  - `photo-picker.test.tsx` (inclui `usePhotoInputs`, a Câmera nativa sem `getUserMedia`, a Galeria de um arquivo só
    com `multiple: false` e o percentual);
  - `despensa-item-photo.test.tsx`: foto do item no painel (menu com e sem foto, capa nova na hora saindo do ícone,
    cancelar sem envio, HEIC recusado antes do envio, falha com "Tentar de novo" dentro do painel reenviando o mesmo
    arquivo, painel fechado e reaberto no meio do envio recebendo a capa nova, painel reaberto depois da resposta com a
    releitura da lista pendente já com a capa nova, reaberto pela linha provisória de um filtro ainda carregando,
    resposta atrasada da foto sem desfazer um ajuste de quantidade mais novo (mesmo `updatedAt`, decide a `versao`), indicador e bloqueio de segundo envio, remover
    com confirmação até voltar ao ícone, 404 do item fechando o painel e `PHOTO_NOT_FOUND` só avisando);
  - `despensa-item-gallery.test.tsx`: galeria (todas as fotos, selo da capa, "Usar como capa" com 44 px, a capa na
    lista e no painel, sem galeria com uma foto) e a validade e o nome na nota na ficha;
  - `responsive-panel.test.tsx` (`ResponsivePanel` e `ConfirmDialog` com `touch`);
  - `despensa-composer-modal.test.tsx` (FOM-12): a tela sem o envio (cabeçalho, lista e o FAB no dock), as classes do
    dock, o modal com os dois botões um por linha, fechar por X/Esc sem perder o texto nem a busca e com o foco no
    FAB, recolher ao fechar sem conteúdo, fotos subindo com o modal fechado, o voltar do aparelho, lendo/erro/gravado
    direto/conferência com o modal aberto, a etapa saindo fechando o modal, o rascunho carregado com o ponto no FAB e
    o envio que não carrega; `despensa-submission-fab.test.ts` (`submissionFabState`, `closeAfterRead`);
    `hooks/useCloseOnBack.test.tsx`;
  - `despensa-composer.test.tsx`: envio fechado só com "Adicionar produto" e "Enviar nota" (44 px, um por linha),
    Galeria e Câmera nativa (`capture="environment"`, sem `getUserMedia`) nos dois, o outro tipo bloqueado com o aviso,
    seções por tipo, expandido e retomado, percentual, os códigos lidos indo no upload da foto de produto e o lote
    acima do teto (sobem 8, aviso das que ficaram de fora, remover habilitado no teto);
  - `despensa-composer-queue.test.tsx`: fila de fotos presa ao rascunho;
  - `despensa-saved-product.test.tsx`: aviso "<nome>: +1 <embalagem> na despensa", o das fotos de fora e, sem Pusher,
    "Envio concluído na despensa." só para o envio de produto, a confirmação consultável com o produto e as fotos de
    fora, o aviso genérico sem o produto na lista, a confirmação lida mesmo quando outra aba já abriu outro rascunho, a
    consulta que falha (503) tentada de novo até avisar uma vez, a confirmação demorando sem atrasar o envio (a foto
    gravada nesse meio e a revisão nova continuam na tela), a consulta que nunca responde expirando e liberando a
    próxima (que avisa sem mexer no rascunho) e nada anunciado sem confirmação;
  - `despensa-depara.test.tsx`: depara aberto já preenchido, seletor com capa e nome filtrando por nome e código,
    Concluir bloqueado até tudo decidido, Ignorar/Desfazer, escolhas que sobrevivem a recarregar, produto novo (foto,
    `itemNota` no upload, lendo → pronto, "Nome na nota" no editor, concluir com o item novo), o código já cadastrado
    virando vínculo com o aviso (e `leituraId` no Concluir), fotos trocadas depois da leitura e leitura refeita em outra
    aba (vista direto no estado final) voltando ao "Ler com IA", e o teto de 8 (remover habilitado, lote maior
    avisando);
  - `despensa-review.test.tsx`: cartões, resumo, ordem calculada uma vez, painel de edição, barra, a tremida quando
    salvar falha e o produto novo só com o código ("Informe o nome", validade);
  - `despensa-list.test.tsx`: grupos, chips, painel do item (− / +, salvar, remover, 404), resultado anterior
    esmaecido na busca, item removido saindo e a tremida quando ajustar ou remover falha;
  - `despensa-screen.test.tsx`;
  - `despensa-motion.test.tsx`: presets que chegam aos nós animados (etapas, estados, grupos, itens, chips, textos) e
    a troca na hora com movimento reduzido;
  - `motion-exit-real.test.tsx`: saídas reais — etapa nova já acionável com a antiga saindo, linha saindo desativada,
    editor da conferência mantendo título e campos até o `animationend` com retorno de foco, overlay/painel sem
    interceptar toques ao fechar, foco levado para fora mantido no fim da saída, outro item aberto durante a saída sem
    texto herdado e o `Select` soltando a trava na hora com a cópia inerte animando a saída;
  - `motion-helpers.test.tsx`: `Collapse`, `PresenceSwap`, `TextSwap`, `AnimatedDetails`, `useShake` e `usePulse` nos
    dois modos de movimento;
  - `pantry-agent-tab.test.tsx`.
- `__tests__/helpers/memory-model.ts` é um modelo Mongoose em memória para os testes de serviço, com índices únicos
  simulados (`memoryModel({ unique })`, E11000).
