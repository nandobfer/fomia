# Módulo: Minha despensa

## Estado

**Implementado** (FOM-1; tela redesenhada mobile first no FOM-2; escaneador de código de barras no FOM-5; câmera da foto
que reconhece o produto ou a nota e fotografa sozinha no FOM-8). Cada pessoa
tem a própria lista de alimentos. Todo item novo entra por um **envio** lido pelo **Agente de Despensa** e passa pela
**Conferência**. Não há cadastro manual. O **Escaneador** soma embalagens a um item já cadastrado pelo código de
barras, ou leva um produto novo pelo mesmo envio e conferência.

## Arquivos

- `src/app/(app)/minha-despensa/page.tsx`: a tela (`pantry.use`).
- `src/app/(tela-cheia)/minha-despensa/escaneador/page.tsx`: o escaneador (`pantry.use`), fora da casca (layout
  `(tela-cheia)` com as guardas de `AppAreaGate`; ver "Escaneador").
- `src/app/api/despensa/**`: rotas finas (tabela abaixo).
- `src/features/despensa/`:
  - `constants.ts`: tipos de embalagem, unidades do conteúdo, formatos e limites, textos da tela;
  - `schemas.ts`: item da conferência, ajuste, resposta do agente e filtros;
  - `normalize.ts`: nome normalizado, código de barras e `escapeRegex` (a função única de escape da busca);
  - `units.ts`: conversão do conteúdo, a identidade da embalagem (`samePackaging`), a exibição (`formatPackaging`) e o
    passo do − / + (`stepQuantity`);
  - `legacy.ts`: `legacyToPackaging`, o formato antigo (`quantidade` + `unidade`) em embalagens × conteúdo (migração);
  - `grouping.ts`: `groupPantryItems`, o agrupamento da lista por categoria;
  - `merge.ts`: `planMerge`, as regras de soma;
  - `scanner/`: `codes.ts` (`scannedCode`, `typedCode`), `scan-gate.ts` (`createScanGate`, bloqueio de repetição),
    `flow.ts` (`unknownScanFlow`, `unknownScanStep`), `detector.ts` (`createCodeDetector`, nativo ou ponyfill) e
    `routes.ts`;
  - `agent/`: definição do agente, prompt e leitura da resposta;
  - `server/`: configuração do agente, leitor, envio, itens, conferência de leituras paradas e rotina de limpeza;
  - `hooks/usePantry.ts` e `components/`: a tela e a aba do agente (ver "Tela" abaixo);
  - `hooks/usePhotoUploadQueue.ts`: a fila de fotos presa ao rascunho, única para o envio e o escaneador;
  - `hooks/useBarcodeScanner.ts`: câmera e laço de leitura do escaneador.
- `src/components/ui/photo-picker.tsx`: `PhotoPicker` genérico, com as opções **Galeria** e **Câmera**, e o hook
  `usePhotoInputs` (inputs e triagem de tipo e tamanho, ponto único também para os atalhos do envio fechado).
- `src/components/ui/camera-capture.tsx` (`CameraCapture`), `src/components/ui/camera/` (stream, gestos, zoom, foco,
  mira, anel de foco, fator de zoom e captura), `src/lib/camera.ts` e `src/lib/camera-frame.ts`: a câmera própria da
  foto (FOM-6, FOM-7) e as funções de câmera compartilhadas com o escaneador (`cameraSupportError`, `cameraErrorOf`,
  `openCameraStream` com `CAMERA_RESOLUTION`, `cameraControls`, constraints de foco e zoom, `sensorRotation` e
  `sensorPointOf`, geometria da prévia; e os hooks `useCameraGestures`, `useCameraZoom` e `useTapToFocus` com o anel
  e o fator de zoom). Ver "Câmera da foto" abaixo.
- `src/lib/camera-vision/` e `src/components/ui/camera/use-camera-vision.ts`, `use-auto-capture.ts`,
  `camera-highlight.tsx`, `camera-shutter.tsx`: o reconhecimento no aparelho (FOM-8). Ver "Reconhecimento na câmera
  da foto" abaixo. `public/vendor/mediapipe/r2/`: WASM e modelos servidos pelo app.
- `src/features/despensa/camera-vision.ts`, `server/camera-vision-settings.ts`, `components/CameraVisionTab.tsx` e
  `hooks/useCameraVisionSettings.ts`: a configuração do reconhecimento (aba "Câmera da foto" do hub Agentes).
- `src/components/ui/responsive-panel.tsx`: `ResponsivePanel` (painel inferior ou tela cheia no celular, janela a
  partir de `md`).
- `src/lib/db/models/PantryItem.ts` (`pantry_items`) e `PantrySubmission.ts` (`pantry_submissions`).
- `src/lib/db/models/AppMigration.ts` (`app_migrations`), `src/lib/db/migrations/grant-pantry-permission.ts` e
  `src/lib/db/migrations/migrate-pantry-packaging.ts` (FOM-3).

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
| `nutricional` | Porção (valor e unidade), kcal, carboidratos, açúcares totais e adicionados, proteínas, gorduras totais, saturadas e trans, fibra (g) e sódio (mg). Todos opcionais |
| `nutricionalExtra` | Linhas livres: nome, valor e unidade |
| `fotos` | Fotos de embalagem; a primeira (frente) é a miniatura |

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
  - mostra "Será somado a <nome> (<2 pacotes de 5 kg>)" pela mesma `planMerge` do servidor, "Mesmo código de barras de
    <nome>: vale a embalagem já cadastrada (<pacote de 5 kg>)." quando o código é igual e a embalagem não, e "Não
    está na nota" para embalagens sem item na nota;
  - só salva com nome, embalagens maior que zero, tipo da lista e conteúdo completo (valor e unidade, ou nenhum); os
    itens incompletos ficam destacados;
  - "Cancelar" (com confirmação) apaga o envio e as fotos sem gravar nada;
  - com **produto escaneado** no envio (ver "Escaneador"): o item dele mostra o selo "Produto escaneado" e o código
    escaneado, só de leitura ("Código escaneado (não editável)"). A marcação só é implícita quando a leitura trouxe
    uma única proposta ligada às fotos escaneadas e o envio não contém nota, texto nem outras fotos. Em envio misto,
    o vínculo sugerido pela IA não confirma o produto. Nos demais casos, "Qual destes é o produto escaneado (<código>)?"
    bloqueia o salvamento até a confirmação, mesmo que reste só um item após uma remoção. Marcar leva o item a 1
    embalagem e ao código escaneado; trocar a marcação devolve ao anterior a quantidade independente e o código
    proposto pela IA. O provável produto aparece primeiro até a confirmação; depois, o cartão confirmado vai ao topo.
    Vale na despensa e no painel do escaneador (o mesmo `ReviewPanel`).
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
  - item alterado no meio (ex.: ajuste de quantidade confirmado) ou o mesmo código de barras gravado por outro
    salvamento simultâneo (E11000 do índice único): o plano é refeito sobre o estado atual e soma no item que o outro
    gravou (até 3 vezes; depois, 409 `PANTRY_CHANGED`);
  - soma que passa do maior número finito (embalagens ou conteúdo a granel) não é gravada (400 `QUANTITY_OVERFLOW`);
   - envio com código escaneado: o corpo leva `escaneado` (a chave do item marcado). A marcação implícita é verificada
     pelas propostas originais, pelo texto e pelas fotos gravadas. Sem marcação válida: 400 `SCANNED_ITEM_REQUIRED`; chave fora dos itens: 400
    `REVIEW_ITEM_UNKNOWN`. O item marcado recebe o código escaneado por cima do que veio (o OCR da foto não vale)
    antes da `planMerge`, então soma num item já salvo com o mesmo código;
  - audita `SALVAR_DESPENSA` (com `codigoEscaneado`, quando houver).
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
  - um item salvo só permite **ajustar a quantidade de embalagens** (`{ quantidadeEmbalagens ≥ 0 }`, auditoria
    `AJUSTAR_QUANTIDADE_DESPENSA` com a embalagem e o conteúdo, sobe a `versao`) e **remover**. O payload antigo
    (`{ quantidade }`, de uma aba aberta antes da FOM-3, quando o número podia ser peso ou volume) responde **409**
    `PANTRY_CLIENT_OUTDATED` ("A tela está desatualizada. Recarregue a página e ajuste a quantidade de novo.") sem
    gravar nada: 90 g nunca vira 90 embalagens; corrigir a embalagem ou o conteúdo é remover e fazer um
    envio novo (D3 da FOM-3); com a confirmação "Remover <nome> da sua despensa?", apagando as fotos (auditoria
    `REMOVER_ITEM_DESPENSA`);
  - com quantidade 0, o item aparece como "Em falta";
  - trocar, inserir ou remover a foto da capa pelo painel (FOM-11; auditoria `ADICIONAR_FOTO_DESPENSA` e
    `REMOVER_FOTO_DESPENSA`), ver "Foto do item no painel" na seção "Lista".
- **Tela (FOM-2, mobile first: celular de 360 a 430 px primeiro, depois tablet e desktop):** ver a seção "Tela".
- **Rotina diária `despensa-limpar-envios` (03:30):** descarta envios em `rascunho`, `conferencia` ou `erro` sem
  mudança há mais de 7 dias e apaga as fotos registradas para exclusão (inclusive as que o Storage recusou antes);
  uma reserva de foto do item ainda no prazo (`liberarEm` no futuro, FOM-11) fica para a próxima rodada.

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
  A etapa da conferência é uma coluna `min-h-full` e o contêiner cresce nela (`flex-1`), para a barra de ações
  continuar na base. Dentro de cada etapa, carregando → erro → conteúdo com `fadeUp`; o envio mantém a mesma chave
  enquanto aparece (nenhuma animação o desmonta).
- **Painéis e menus:** `ResponsivePanel` desliza de baixo no celular (`sheet` inteiro; `fullscreen` 1 rem, entrada e
  saída simétricas) e faz zoom 95% → 100% na janela a partir de `md`; a saída dura 150 ms e o overlay deixa de
  interceptar toques ao fechar (overlay e painel com `pointer-events: none` por `style` durante a saída). O editor da
  conferência mantém o último item (título e campos, desabilitados) até o fim da saída, com um editor por item (`key`
  pela `chave`). Se a pessoa já levou o foco a outro controle (ex.: a busca) durante a saída, ele fica lá. Os `Select`
  do editor abrem animados; ao fechar, a lista real sai na hora (o próximo campo já responde ao toque) e uma cópia
  inerte anima a saída. O menu Galeria/Câmera e o `ConfirmDialog` animam pelas classes
  dos compartilhados (`tw-animate-css`).
- **Envio:** "Lendo o envio…" ↔ formulário com `fadeUp`; erro de leitura, avisos, atalhos compactos, resumo do
  rascunho e as dicas de fotos subindo/envio desatualizado entram e saem com `Collapse` (o resumo troca com `TextSwap`).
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

### Envio (`SubmissionComposer`)

- No topo, logo abaixo do cabeçalho "Minha despensa" e do aviso "Não foi possível atualizar o envio…" (quando
  houver). A lista vem logo depois, na primeira dobra.
- **Fechado:** o campo "O que você comprou?" (uma linha) e os botões "Nota fiscal" e "Embalagem". Cada um abre um menu
  com **Galeria** e **Câmera**; a foto escolhida já sobe (como nota ou embalagem) e o envio expande. O link
  **"Escaneador"** (`ScanBarcode`, 44 px) leva a `/minha-despensa/escaneador`: no celular em linha própria, largura
  toda (três botões em 360 px cortariam "Nota fiscal"); a partir de `sm`, na mesma linha. Nunca fica desabilitado
  (produtos já cadastrados se adicionam sem o agente). Com produto escaneado aguardando, o envio avisa "Produto
  escaneado (<código>) aguardando fotos: continue no Escaneador.", com link. Com conteúdo, o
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

### Câmera da foto (`CameraCapture`, FOM-6 e FOM-7)

- **Por que existe:** o `<input type="file" capture="environment">` não escolhe a lente no Android. O Chrome e o
  WebView só repassam sim/não ao app de câmera do sistema, que costuma reabrir na última lente usada (a selfie). Por
  isso o botão **Câmera** (do `PhotoPicker`, do menu do envio fechado e do produto desconhecido do escaneador) abre a
  câmera própria, decidida em um ponto só: `usePhotoInputs.openCamera`.
- **Sempre na traseira, sem trocar de lente (FOM-7):** não há botão de alternar para a frontal nem contagem de
  câmeras. Cada abertura exige a lente primeiro: `getUserMedia({ video: { facingMode: { exact: "environment" }, width:
  { ideal: 3840 }, height: { ideal: 2160 } }, audio: false })`. Com `ideal`, o navegador pesaria a lente junto com a
  resolução e poderia entregar a frontal. Só quando a lente não existe (`OverconstrainedError` ou `NotFoundError`:
  webcam, aparelho de uma câmera) a segunda tentativa relaxa para `facingMode: { ideal }` e recebe a câmera que
  houver; permissão negada não tenta de novo, nem a abertura que já foi fechada enquanto a primeira tentativa era
  avaliada (`openCameraStream(stillWanted)`). Quando o navegador conhece o constraint `zoom`
  (`getSupportedConstraints().zoom`, Chromium), cada tentativa pede também `zoom: true` (acesso ao zoom do sensor; sem
  esse pedido, o Chromium não expõe o zoom em `getCapabilities()`); se esse pedido for recusado (`TypeError`,
  `OverconstrainedError` do `zoom` ou `NotAllowedError` com a permissão comum de câmera já concedida em
  `navigator.permissions.query({ name: "camera" })`, isto é, só o controle de movimento/zoom bloqueado), a mesma lente
  abre sem ele e fica o zoom digital. `NotAllowedError` com a câmera negada ou ainda sem decisão continua sendo
  "Permita o acesso à câmera", sem nova tentativa. O conteúdo do diálogo ganha uma `key` nova a cada abertura: zoom e
  foco recomeçam do zero, nada é guardado entre aberturas.
- **Tela cheia:** a prévia (sem espelhar) cobre a tela inteira (`object-cover`), sem faixas pretas. "Fechar câmera"
  fica no canto superior direito, compensando `env(safe-area-inset-top)` e `env(safe-area-inset-right)` no próprio
  elemento; "Tirar foto" fica centralizado embaixo (habilitado só quando a prévia reproduz e tem quadro:
  `readyState >= 2` ou `loadeddata`). As barras dos botões não recebem toques (`pointer-events-none`, só os botões
  recebem, e só com a câmera aberta: durante o fade de saída eles herdam o `pointer-events: none` do diálogo): a
  imagem em volta continua sendo prévia para o foco e a pinça. O foco inicial fica no próprio diálogo; o
  leitor de tela ouve "Câmera pronta".
- **Mira:** uma cruz fina no centro (`CameraReticle`, branca com sombra escura, sem interceptar toques). É um
  componente próprio porque a parte 2 (FOM-8) reconhece o produto no centro.
- **Gestos** (`useCameraGestures`, Pointer Events sobre a prévia com `touch-action: none`: a página não faz zoom nem
  rola):
  - **toque** (até 10 px e 500 ms, um dedo só): na hora, sem esperar o duplo toque, aparece o anel de foco animado
    no ponto (`CameraFocusRing`: entra encolhendo em ~200 ms e some em fade; com movimento reduzido, só opacidade).
    O toque **reinicia a busca de foco** (`useTapToFocus` → `useCameraFocus`, FOM-7 revisão pós-merge): no Android,
    o Chromium grava o `continuous` sempre com o mesmo pedido ao Camera2 (`CONTINUOUS_PICTURE` com
    `AF_TRIGGER_IDLE`), então reenviá-lo não faz nada, e o `single-shot` não é aplicado na prévia (só no
    `takePhoto`). Trocar o modo de foco zera o algoritmo, por isso, quando o track tem `manual` e a faixa
    `focusDistance` (`focusRestartConstraints`), o toque aplica `{ focusMode: "manual", focusDistance }` (a
    distância atual de `getSettings()`, ou o máximo da faixa) e, `FOCUS_RESTART_MS` (150 ms) depois, o
    `continuous` de novo, com o ponto quando houver foco por ponto (`getSupportedConstraints().pointsOfInterest` ou
    o campo em `getSettings()`). Sem `manual`, aplica direto o `continuous` com o ponto (o `single-shot` só sem
    contínuo); sem ponto, só reaplica o `continuous`. Com ponto, depois de `FOCUS_HOLD_MS` (3 s) volta à região
    padrão reenviando o contínuo com o ponto central (`defaultFocusRegionConstraints`), sem reiniciar a busca. Um novo
    toque cancela o contínuo pendente e recomeça; o início de uma pinça aplica na hora o contínuo pendente (o foco
    não fica travado no manual); trocar de track ou fechar cancela tudo. Se a volta com o ponto for recusada, aplica o
    `continuous` sem ponto (e não agenda a volta ao centro); se essa também for recusada depois do `manual`, continua
    tentando (150 ms, 300 ms, 600 ms… até `FOCUS_RETRY_MAX_MS`, 1 s, entre tentativas) até ser aceita, o track
    acabar ou outro toque recomeçar, para a lente não ficar parada na distância manual. Como os modos vão em
    `advanced`, que o navegador pode ignorar resolvendo a promessa, a volta só conta quando o track, se informar
    `getSettings().focusMode`, já estiver no modo pedido; resolvida com o modo ainda `manual`, vale como recusa. As demais falhas do `applyConstraints` são ignoradas. O anel pertence ao track em que foi
    tocado: com outro track (câmera parada e reaberta), não reaparece sem toque novo.
    Tocar nunca tira foto.
    O ponto tocado vira ponto do quadro exibido (0–1) considerando o cover e o zoom digital (`viewPointToFrame`) e
    depois ponto do sensor (`sensorPointOf`): o `pointsOfInterest` vai nos eixos do sensor (o Chromium o passa
    direto para a região de medição do Camera2, sem girar), e no Android o quadro exibido já vem girado pela
    orientação do sensor, que a Web não expõe. `sensorRotation` assume a traseira a 90° (quase todos os celulares)
    menos a rotação da tela (`screen.orientation.angle`): 90° em retrato, 0° em paisagem. Num sensor a 270° o
    ponto vai ao lado oposto (perto da mira o erro é pequeno) e a busca recomeça igual. Fora do Android a rotação
    é 0; no ChromeOS é `null` e o toque só reinicia a busca, sem ponto. No **iOS Safari** não há `focusMode`,
    `pointsOfInterest` nem `zoom`: o toque fica só no anel (limite da plataforma; a reserva é "Usar câmera do
    aparelho");
  - **pinça:** aproxima e afasta. Com `getCapabilities().zoom`, usa o zoom do sensor (de 1×, ou do mínimo se for
    maior, até o máximo do aparelho, arredondado pelo `step`), aplicando só o último valor por quadro
    (`requestAnimationFrame`, sem enfileirar `applyConstraints`). A fila pertence ao track: a resposta de um track
    antigo (aba oculta e reaberta) é ignorada e não mexe na fila nem no zoom do atual. Sem zoom do sensor, zoom
    digital de 1× a 4× (`DIGITAL_ZOOM_MAX`): a prévia escala em torno do centro. Se o sensor recusar depois de já ter
    aplicado um zoom, o digital vale por cima do zoom em que o sensor ficou (o efetivo de `getSettings().zoom`, ou o
    último confirmado): pedidos 3× com o sensor em 2× são 1,5× digitais, e o fator mostrado é o total. A recusa do
    primeiro pedido de um track (a abertura em 2× do escaneador) mantém o fator pedido, em zoom digital. Conta como
    recusa também a promessa resolvida com o sensor em outro zoom: o navegador pode ignorar o conjunto `advanced` que
    não consegue cumprir, então, quando há `getSettings().zoom`, o efetivo é conferido contra o valor
    arredondado pelo `step`, com folga de um quarto de passo (o zoom anterior, um passo ao lado, não passa). Durante o
    gesto, o fator aparece discreto acima do disparo ("2,0×") e some cerca de 1 s depois; como o anel, pertence ao
    track do gesto e não reaparece com outro;
  - **duplo toque** (segundo toque em até 300 ms e a até 40 px): volta a 1× (o fator de abertura do
    `useCameraZoom`; no escaneador, 2×), no lugar do segundo foco. Depois de
    uma recusa do sensor, a prévia vai na hora para a base em que ele ficou e o sensor é pedido de novo em 1×:
    confirmado, o zoom do sensor volta a valer (base 1, pinça pelo sensor); recusado, fica na base. Há uma volta por
    track: outro duplo toque antes da resposta reaproveita a mesma, sem novo pedido. Uma pinça feita depois do último
    duplo toque, enquanto o sensor ainda responde, não é apagada: a confirmação mantém o fator dela e o leva ao
    sensor pela fila; sem pinça depois do último duplo toque, fica em 1× (a base antiga nunca é reenviada). Um gesto que teve dois dedos nunca vira toque, e o toque de antes de uma pinça não forma
    duplo toque com o de depois dela.
- **Foco ao fechar:** aberto por estado, o diálogo recebe de quem abriu o alvo do retorno (`openCamera(returnFocus)`,
  com o `useReturnFocus` do `ResponsivePanel`): o botão Câmera do `PhotoPicker` ou, no atalho do envio fechado, o
  botão que abriu o menu (o item do menu já saiu da página).
- **Saída:** durante o fade de saída, overlay e conteúdo ficam com `pointer-events: none` (o mesmo `CLOSING_STYLE` do
  `ResponsivePanel`): o primeiro toque na tela de origem já chega ao controle.
- **Resposta atrasada:** a câmera que responde depois de a abertura ter sido fechada é parada e nunca vai para o
  vídeo.
- **Foto = tela:** sem objeto reconhecido (ou com o reconhecimento desligado; ver FOM-8 abaixo), a foto é o
  enquadramento da prévia: o recorte visível do quadro (`visibleFrameRect`: o cover
  centralizado e, com zoom digital, a parte ampliada; o zoom do sensor já chega no quadro) desenhado em pixels
  nativos, sem ampliar, para manter a maior resolução possível daquele enquadramento. Esse recorte vira JPEG (qualidade 0,9; refeito em 0,75 se passar do limite de tamanho) chamado
  `camera-<timestamp>.jpg`, entra pela mesma triagem (`screenPhotos`) e pelo mesmo `onAdd` da Galeria, e o diálogo
  fecha (uma foto por abertura). Ainda grande demais: recusa por tamanho, como hoje. Fechar ou desmontar durante a
  codificação invalida a foto: ela não é enviada nem fecha uma nova abertura.
- **Câmera desligada:** os tracks param ao fechar, ao desmontar, com a aba oculta e no `pagehide`, e reabrem na
  traseira ao voltar.
- **Erros e reserva nativa:** sem `getUserMedia` ou fora de HTTPS, o botão Câmera aciona direto o input nativo de
  antes (`capture="environment"`). Com erro na câmera própria ("Permita o acesso à câmera para tirar a foto.",
  "Nenhuma câmera encontrada.", "Não foi possível abrir a câmera." ou, quando o stream abre mas o vídeo não
  reproduz, "Não foi possível mostrar a imagem da câmera."), os tracks param e aparecem **"Tentar novamente"** e
  **"Usar câmera do aparelho"** (fecha e abre o input nativo).

### Reconhecimento na câmera da foto (FOM-8)

- **O que faz:** com o reconhecimento ligado, a câmera da foto reconhece **no aparelho** o objeto sob a mira, o
  destaca, tira a foto sozinha quando o enquadramento está bom e salva **só o objeto** com margem. Nada é enviado
  antes da foto. O botão "Tirar foto" continua disponível. Continua uma foto por abertura: a câmera fecha depois da
  foto (decisão D2).
- **Modo da foto (`subject`):** `nota` na seção Nota fiscal (envio expandido e atalho do envio fechado); `produto` em
  Embalagens e no produto desconhecido do escaneador (Embalagem e Rótulo; a tabela nutricional de perto entra como
  foto de perto). O modo só muda o recorte: a nota tenta os 4 cantos para endireitar.
- **Modelo:** MediaPipe Interactive Segmenter (`@mediapipe/tasks-vision` 1.3.0, Apache 2.0), com o centro da mira
  como ponto: isola o objeto sem depender de classe (caixa, pacote, sachê, lata, nota). Dois modelos, escolhidos na
  aba **"Câmera da foto"** de **Integrações › Agentes** (decisão D1):
  - **MagicTouch clássico** (`magic-touch`, `InteractiveSegmenterLegacy` + `magic_touch.tflite`, 6,2 MB), o padrão:
    um passo por quadro, máscara 0/1;
  - **Interactive Segmenter** (`interactive-segmentation`, `InteractiveSegmenter` + `interactive_segmentation.task`,
    30,5 MB): `setImage` + `segment` a cada quadro, bem mais lento; deixa o fundo em ~0,4–0,6 e o objeto em 1.
  Os dois baixam também o WASM (`vision_wasm_module_internal`, 15 MB). Tudo fica em `public/vendor/mediapipe/r2/`
  (decisão D3), com cache `public, max-age=31536000, immutable` (`next.config.ts`): o WASM numa pasta com a versão e
  cada modelo com o começo do SHA-256 no nome. Teste confere o WASM contra o pacote instalado e os modelos contra o
  SHA-256 do catálogo (`src/lib/camera-vision/models.ts`). Atualizou o pacote: troque a pasta e os arquivos.
- **Configuração:** `ai_feature_settings`, chave `camera-visao`, `{ enabled, model }` (padrão: ligado,
  `magic-touch`), gravada pela central (`persistAgentSettings`: auditoria `FeatureIA` e o aviso ao app). Sem provedor
  de IA e sem `defineAiAgent`: o modelo roda no aparelho. A aba usa a mesma escolha visual dos provedores
  (`AiProviderTabs` com as opções dos modelos, nome e tamanho do download) e o interruptor **Ligado**. Sem
  `integrations.edit` (a página abre com `integrations.view`), a aba fica **somente leitura**: campos desabilitados,
  sem Desfazer/Salvar e o aviso "Somente leitura: alterar esta configuração exige a permissão de editar
  integrações." (o `PUT` continua recusando com 403). A câmera lê
  `GET /api/despensa/camera` (`pantry.use`, só `{ vision: { model } | null }`) pelo `useCameraVisionSettings`; sem
  resposta, desligado ou falha, a câmera abre sem reconhecimento.
- **Carga:** o motor entra por `import()` só quando a câmera abre, num **Web Worker** (a inferência fica fora da
  thread da página; é do navegador, não um worker de servidor). O worker é pedido como módulo, mas só o dev
  (Turbopack) o mantém assim: o build de produção (`next build --webpack`) gera um **worker clássico**. O carregador
  do MediaPipe chama `importScripts` e só cai em `self.import` quando ela lança `TypeError`; no worker clássico ela
  executaria o `vision_wasm_module_internal.js` (um ES module) e daria `SyntaxError` não tratado — em produção o
  reconhecimento nunca carregava. Por isso `installModuleScriptLoader` (`worker-loader.ts`) faz `importScripts`
  lançar `TypeError` para as URLs abaixo do diretório do WASM e o MediaPipe vem **sempre por `import()` nativo**,
  nos dois tipos de worker; as demais URLs (chunks do próprio webpack) seguem para o `importScripts` original. O
  carregador apaga a fábrica depois de cada tarefa, por isso cada worker roda **um** delegado: começa na
  **GPU**; se ela falhar (inclusive a máscara toda zerada no aquecimento, visto no modelo novo com GPU emulada) ou se
  os quadros reais passarem de 300 ms (mediana de 3, depois do primeiro; um quadro acima de 1,5 s já decide), um
  worker novo na **CPU** assume e o antigo termina o quadro em análise. Tempo máximo de carga: 20 s (clássico) ou
  60 s (novo). Um motor por modelo por sessão da página, reaproveitado entre aberturas, com **no máximo uma
  análise em andamento** entre todas elas: fechar e reabrir com uma análise pendente descarta os quadros da nova
  abertura (bitmap fechado, resposta `null`, sem contar como falha) até a pendente responder; nada se acumula no
  worker.
- **Laço** (`useCameraVision`): com a câmera mostrando quadros, a **área visível** (`visibleFrameRect`: cover e
  zoom digital já descontados) é copiada em resolução cheia (`createImageBitmap`) e, dessa cópia, sai a reduzida
  (lado maior de 320 px) que vai ao worker: o modelo e a foto veem o mesmo quadro. Uma análise por vez e no máximo
  a cada 66 ms (`requestVideoFrameCallback`, senão `requestAnimationFrame`): quadros que chegam com outro em análise
  são descartados. A cópia cheia acompanha o resultado (`frame.source`); ficam abertas só as das duas últimas
  análises, e todas fecham ao fechar a câmera. Pausa na captura, na pinça (e até o fator de zoom sumir) e com a aba
  oculta. O worker guarda os tons do quadro anterior e cada observação traz o **movimento do conteúdo**
  (`frameMotion`, em meia resolução e **só nos pixels com detalhe** — contraste local ≥ 24 em um dos dois quadros —,
  por menor que seja o detalhe, para o papel liso não diluir um traço ou poucas linhas de texto). Sempre busca o
  deslocamento que melhor alinha os dois quadros (até 4 px da meia resolução), comparando toda estrutura acima do
  ruído (contraste local ≥ 6, inclusive transições suaves como as pontas graduais de um traço) e a vizinhança 3×3
  dela pelo **erro quadrático médio descontada a variação uniforme de brilho** (a média da diferença com sinal, para a
  exposição automática oscilando não favorecer nenhum deslocamento), que guarda toda diferença coerente mesmo
  pequena, sobre o **mesmo conjunto de
  amostras** em todos os deslocamentos (fora do quadro vale o pixel da borda mais próximo, a borda estendida), para
  nenhum deslocamento ganhar por descartar amostras e o detalhe junto da borda continuar na decisão. Entre
  alinhamentos equivalentes (erro até o melhor × (1 + 10% + 4/√N), com N amostras, pela
  flutuação do ruído), vale o menor deslocamento, para que o tremor numa textura repetitiva (faixas) não vire um
  deslocamento grande. Se esse deslocamento for de 2 px ou mais (4 px do quadro analisado), o movimento vale 255
  (andou); senão (parado ou tremor), vale a diferença média dos tons (0–255) nos pixels com detalhe **depois de
  alinhar** por ele, para o tremor numa textura de alto contraste não contar como movimento (uma mudança de exposição
  de 14 tons dá 14, abaixo do limite). Sem nenhum pixel com detalhe, o movimento é inconclusivo e a foto de perto não
  conta como parada.
  Três falhas seguidas desligam o reconhecimento naquela abertura, em silêncio.
- **Da máscara ao objeto** (`region.ts`, puro): limiar de Otsu entre 0,5 e 0,9; componente conectado que contém o
  centro (centro fora do objeto = nada reconhecido); retângulo normalizado, cobertura e toque na borda (2%).
  Cobertura ≥ 90% = **foto de perto** (vale a área visível inteira). Na nota: casca convexa reduzida a 4 cantos,
  aceitos só com ângulos entre 45° e 135°, nenhum lado menor que 10% do maior e área até 10% diferente da do objeto;
  senão, recorte retangular. Nitidez (variância do Laplaciano ≥ 40) e exposição (média entre 40 e 215, até 15% de
  pixels estourados) medidas no recorte do objeto (`quality.ts`).
- **Destaque** (`CameraHighlight`): borda `primary` com brilho e pulso sobre o retângulo (suavizado entre quadros,
  média exponencial 0,5) e o resto escurecido e desfocado por quatro faixas (`bg-black/40` + `backdrop-blur-sm`), em
  percentual da prévia. A borda anda por mola entre as análises; com movimento reduzido, vai direto e não pulsa. Não
  intercepta toques. Leitor de tela: "Produto reconhecido", "Nota reconhecida" e "Foto em instantes".
- **Disparo automático** (`autoCaptureStep`, puro; `useAutoCapture`): objeto parado (IoU ≥ 0,9 com a análise
  anterior; na **foto de perto**, cujo retângulo é sempre a tela inteira, parado = movimento do conteúdo ≤ 20, para
  não disparar deslizando pela nota comprida), retângulo entre 30% e 85% da área visível sem encostar na borda (ou
  foto de perto), nítido e com exposição aceitável por **600 ms seguidos**: o anel de contagem em volta do disparo
  enche nesse tempo (animação) e volta a zero se algo cair. A foto **só sai numa análise nova** que completa os
  600 ms (o fim do anel sem resultado novo não dispara: o objeto pode ter saído depois da última análise), com
  `navigator.vibrate(30)`, e é recortada **do próprio quadro analisado** (a cópia cheia), nunca do vídeo ao vivo:
  o retângulo sempre corresponde à imagem salva. Análise que chega mais de 1 s depois de o quadro ser copiado não
  conta para a janela nem dispara. Lacuna entre duas análises maior que 1 s recomeça a
  janela (modelos mais lentos que isso não disparam sozinhos; o manual continua). A pinça (e o ajuste do zoom até
  o fator sumir) e a captura suspendem o automático: a contagem some na hora e só recomeça, do zero, com duas
  análises da nova escala. Depois de um disparo, o automático desarma até o objeto sumir da mira por 400 ms ou a mira
  passar para outro objeto (IoU < 0,3): uma foto que falhou não é repetida em sequência.
- **Botão manual:** discreto (menor e translúcido) enquanto há objeto reconhecido; volta ao destaque 4 s sem
  reconhecimento ou sem modelo. Usa o objeto e o quadro da última análise se ela tiver até 500 ms **e reconheceu um
  objeto**; senão (inclusive com análise recente sem objeto), a área visível do vídeo ao vivo no momento do toque.
- **Recorte** (`captureTarget`, puro): sem objeto ou de perto, a área visível; com objeto, o retângulo com 6% de
  margem de cada lado em pixels do quadro cheio; na nota com 4 cantos, os cantos (2% de margem) endireitados por
  homografia e amostragem bilinear (`perspective.ts`) no tamanho do maior de cada par de lados. Mesmo JPEG, nome,
  triagem e limite de tamanho da foto manual. Sem fundo transparente.
- **Reserva:** sem Worker, `createImageBitmap` ou `OffscreenCanvas`, com falha ou demora na carga, a câmera funciona
  como na FOM-7 (manual, área visível), sem mensagem de erro na tela. Cada falha de carga (GPU e CPU) fica só no
  console: `[camera-vision] Falha ao carregar o reconhecimento (<modelo>, <delegado>): <motivo>` — no celular, pelo
  `chrome://inspect` (worker `camera-vision-gpu`/`-cpu`). Enquanto o modelo carrega, um aviso discreto acima do
  disparo diz "Preparando reconhecimento…" e nada fica bloqueado.
- **Medido no spike** (Chromium sem GPU, GPU emulada em software): clássico carrega em ~6 s e analisa um quadro em
  ~110–170 ms na CPU (2,2 s na GPU emulada, trocada pela CPU sozinha); o modelo novo leva ~4,3 s por quadro na CPU e
  devolve máscara zerada na GPU emulada. Tempos em celular real ficam na conferência visual abaixo.
- **Conferência exige a imagem de produção** (`docker compose up -d app`): dev e produção geram workers de tipos
  diferentes, e os testes simulam o worker. `/vendor/*` (MediaPipe e zxing) é rota pública do proxy
  (`PUBLIC_ROUTE_PATTERNS`): são arquivos abertos e versionados, e o 307 para o login herdaria o cache imutável.
  Como até a r1 (`/vendor/mediapipe/1.3.0/…` e `/vendor/mediapipe/models/…`) esse 307 podia ter ficado guardado
  no navegador, os arquivos passaram para a revisão `r2` (`MEDIAPIPE_ASSETS_DIR` em `models.ts`): o worker nunca
  pede uma URL antiga. Suba a revisão sempre que um caminho já servido puder ter ficado com resposta errada em cache.
  Na conferência, um aparelho que já abriu a câmera na versão anterior deve reconhecer sem limpar o cache.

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
- **Edição completa** (`ReviewItemSheet`): tela cheia no celular, janela a partir de `md`, com todos os campos, as
  "Informações nutricionais" recolhidas e as fotos (Usar/Tirar e Capa). Cada mudança vale na hora; "Concluir" só
  volta, e "Remover da conferência" fica no rodapé do painel.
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
- **Linha:** a linha inteira é o alvo de toque ("Abrir <nome>"), com miniatura, nome, embalagens × conteúdo ("2
  pacotes de 5 kg") e marca.
- **Painel do item** (`PantryItemSheet`): painel inferior no celular, janela a partir de `md`. Detalhes só de leitura
  (capa, "Embalagem" — "pacote de 5 kg" —, marca, categorias, código de barras e "Informações nutricionais"
  recolhidas, só quando há dados), a quantidade de embalagens ("Quantidade (pacotes)") com − / + (passo de 1
  embalagem; o − para em 0, o campo aceita
  qualquer valor ≥ 0), "Salvar" (habilitado só com valor válido e diferente do atual) e "Remover" com a confirmação
  "Remover <nome> da sua despensa?". Cada abertura monta um painel novo: fechar sem salvar descarta a mudança. Resposta
  404 (item removido em outra aba) fecha o painel e relê a lista. O selo "Em falta" do painel acompanha a quantidade
  em edição. O passo nunca inverte o sentido (como `addQuantity`: se o arredondamento levaria o + a um valor menor ou
  igual, fica o resultado exato). Fechar devolve o foco à linha tocada (guardada no clique); se o item saiu (removido
  ou 404), ao título "Itens", mesmo que a linha ainda esteja na página até a lista ser relida.
- **Foto do item no painel** (`PantryItemPhotoButton`, FOM-11): a capa (ou o ícone de embalagem, sem foto) é um
  botão de 80 px com um selo de câmera no canto, rótulo "Trocar foto do produto" (com foto) ou "Adicionar foto do
  produto" (sem foto). Tocar abre o menu Galeria / Câmera — o mesmo `usePhotoInputs` do envio (câmera própria na
  traseira com o reconhecimento configurado; o `<input capture="environment">` como reserva), com a Galeria limitada
  a **uma** foto (`multiple: false`). Com foto, o menu tem também "Remover foto", que pede "Remover esta foto de
  <nome>?".
  - Só JPG, PNG e WEBP (`PANTRY_ITEM_PHOTO_MIME_TYPES`, na tela e no servidor): HEIC não é mostrado pelo Chrome e a
    capa viraria o ícone de embalagem. HEIC escolhido é recusado antes do envio com "<arquivo>: Formato não aceito
    para a foto do produto. Use JPG, PNG ou WEBP." e a capa atual fica; sem `image/heic` no `accept`, o iOS converte a
    foto da galeria para JPEG. O tamanho segue o limite do envio (10 MB).
  - A foto escolhida vai para `POST /api/despensa/itens/{id}/fotos` e entra **na frente** (`fotos[0]`, a capa); as
    anteriores continuam guardadas. Remover apaga a capa (a próxima vira a capa; sem nenhuma, volta o ícone). O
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
  - A capa do `ScannedItemSheet` (escaneador) continua só leitura.
- Estados: skeleton com o formato de grupos e linhas, "Não foi possível carregar a sua despensa" com tentar de novo,
  "Sua despensa está vazia" e "Nenhum item encontrado" (com busca ou filtro).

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
- (FOM-5, escaneador) **em aparelho real**: um EAN-13 decodificado no Android/Chrome (nativo) e no iOS/Safari
  (ponyfill + `.wasm` do app); a câmera apagada ao trocar de app no iOS e reaberta ao voltar (e se o iOS pede a
  permissão de novo); a câmera nativa do botão "Câmera" do painel com o leitor parado; a tela cheia sem bordas, a
  máscara, os cantos e a linha de varredura (e parada com movimento reduzido); as barras "Voltar" e "Digitar código"
  fora do entalhe e da barra de gestos; os painéis em 360/430 px e no desktop; a barra "Adicionar" da conferência
  encostada na base do painel; o atalho "Escaneador" em linha própria em 360 px; modos Claro e Escuro.
- (FOM-6, câmera da foto) **em aparelho real**: abrir na traseira no Android/Chrome depois de ter usado a selfie no
  app de câmera, alternar e a foto sair da lente exibida, no iOS/Safari e no app instalado; a câmera aberta pelo
  menu do envio fechado (retorno de foco e toques liberados ao fechar), pelo `PhotoPicker` expandido e pelo produto
  desconhecido do escaneador (com o leitor parado); a barra inferior fora da barra de gestos; webcam no desktop;
  permissão negada caindo no "Usar câmera do aparelho"; modos Claro e Escuro.
- (FOM-7, câmera da foto) **em aparelho real** (Chrome Android e iOS Safari): prévia sem faixas pretas em retrato;
  "Fechar câmera" fora do entalhe; mira centralizada e legível sobre fundo claro e escuro; anel de foco no ponto e
  novo ciclo de foco real no Chrome Android antes do disparo (sem ponto: a orientação do sensor não é conhecida);
  foco no ponto fora do centro e a volta à região central depois de 3 s numa webcam com foco por ponto no desktop;
  zoom do sensor numa webcam UVC no Chrome desktop (pedido de acesso ao zoom), inclusive com o controle de
  movimento/zoom bloqueado e a câmera comum permitida; toque e pinça ao lado do disparo e o primeiro toque na
  despensa durante o fade de saída; pinça suave (zoom do sensor e digital), fator visível, duplo toque em 1× e a
  página sem zoom nem rolagem; a foto com o mesmo enquadramento da tela, inclusive com zoom; movimento reduzido.
- (FOM-7, foco ao tocar e leitor, revisão pós-merge) **em aparelho real** (Chrome Android, em dois aparelhos se
  possível): no `chrome://inspect`, `track.getCapabilities()` e `navigator.mediaDevices.getSupportedConstraints()`
  com `manual`, `focusDistance`, `pointsOfInterest` e `zoom`; tocar num ponto fora do centro faz a imagem passar por
  um ciclo de foco e deixa a região tocada nítida (foto da embalagem, da nota e leitor); o leitor abrindo em 2×,
  afastar o celular e o código ficar nítido e ser lido; "Voltar" e "Digitar código" clicáveis sobre a camada de
  gestos; a dica de distância em ~4 s; no iOS, só o anel e o zoom digital.
- (FOM-8, reconhecimento) **em aparelho real** (Chrome Android e iOS Safari): tempo de carga e por quadro dos dois
  modelos e o delegado escolhido; destaque acompanhando a embalagem sem tremer; foto automática só com a embalagem e
  margem; nota destacada, capturada e endireitada; tabela nutricional de perto; fruta/granel pelo botão manual;
  limiares de nitidez e exposição com luz real; modelo sem suporte (WebView, iOS antigo) caindo na câmera da FOM-7;
  um envio real com as fotos recortadas lido pelo Agente de Despensa; a aba "Câmera da foto" nos modos Claro e Escuro.
- (FOM-11, foto do item) o selo de câmera no canto da capa (sem ser cortado pelo painel) e a camada de envio com o
  percentual sobre a capa de 80 px, em 360, 390 e ≥ 1024 px, nos modos Claro e Escuro; o menu Galeria / Câmera /
  Remover foto ancorado na capa; o anel de foco do botão ao abrir o painel pelo teclado (o botão passou a ser o
  primeiro controlável do painel); a troca da capa e a volta ao ícone com e sem movimento reduzido; a Galeria do
  iOS/Safari e a câmera abertas pelo menu; uma foto HEIC da galeria do iPhone chegando como JPEG (sem `image/heic` no
  `accept`); o aviso de falha com "Tentar de novo" ao lado da capa sem cortar o texto em 360 px.

## Escaneador (FOM-5)

Página `/minha-despensa/escaneador` (`pantry.use`; sem a permissão, nem o atalho nem a rota existem), fora da casca:
grupo de rotas `src/app/(tela-cheia)`, com as mesmas guardas da área logada (`AppAreaGate`: sessão, aceite dos
termos, permissões e tempo real) e sem menu, cabeçalho móvel, padding ou animação de página.

### Tela (`PantryScannerScreen`, `ScannerOverlay`)

- Só a imagem da câmera em tela cheia (`fixed inset-0 h-dvh`, `<video playsInline muted>` em `object-cover`, oculto
  do leitor de tela) e o overlay: máscara escura em volta da janela de mira, os 4 cantos (`border-primary`), a linha
  de varredura (`animate-scan-line`, keyframes em `globals.css`; parada no centro com `motion-reduce:animate-none`) e
  "Aponte para o código de barras". No topo, "Voltar" (link para a despensa, com substituição do histórico); na base,
  "Digitar código". As duas barras compensam a área segura no próprio elemento; botões de 44 px. O overlay não
  recebe toques (`pointer-events-none`; só os botões e o aviso de erro recebem): o resto chega à prévia.
- **Gestos (como na câmera da foto, FOM-7 revisão pós-merge):** o vídeo fica numa camada com `useCameraGestures`
  (`touch-action: none`). Toque → anel e foco ao tocar (`useTapToFocus`, a mesma reinício da busca com `manual` →
  `continuous` e o ponto nos eixos do sensor; ver "Câmera da foto"); pinça → `useCameraZoom` (zoom do sensor, ou
  digital até **2×** com `scale()` na prévia: `SCANNER_DIGITAL_ZOOM_MAX`, opção `digitalMax`, porque acima disso a
  prévia ampliada fica mole) e o fator na tela; duplo toque → volta ao zoom de abertura. O anel e o fator ficam acima
  da máscara.
- **Distância (FOM-7, 2ª reabertura):** abaixo da distância mínima de foco da lente nenhum foco resolve, e o
  `getUserMedia` entrega uma lente só (o app nativo troca sozinho para a ultra-angular perto; a Web não). Com a mira
  grande, a pessoa aproximava até o código enchê-la e caía abaixo dessa distância. Por isso o **zoom de abertura é
  calculado pela lente** (`scannerOpeningZoom`, em `src/lib/camera.ts`): o zoom em que um EAN-13
  (`BARCODE_WIDTH_M` = 37 mm) enche **a mira inteira** (`SCANNER_FILL` = 1, o enquadramento que a tela pede) com o
  celular a `minFocus × SCANNER_FOCUS_MARGIN` (1,3). Com uma fração menor, quem enchesse a mira chegaria mais perto
  que a distância de leitura (com 60%, a ~0,78× o foco mínimo, fora da faixa de foco). `scannerFillDistance` dá a
  distância em que o código enche a mira com um zoom. Entram a distância mínima de foco (`minFocusDistanceOf`: `focusDistance.min` do track, que o Chromium já
  entrega em metros como `1 / LENS_INFO_MINIMUM_FOCUS_DISTANCE`; só vale entre 0,03 e 0,6 m, porque lente de foco fixo
  dá 0 e lente não calibrada dá valor sem sentido), a fração do quadro que a mira cobre na tela (parte visível do
  quadro × largura da mira na prévia, medidas no DOM quando o track chega, pelo `onTrack` do `useBarcodeScanner`, no
  mesmo lote do track) e `FRAME_WIDTH_PER_METER` (0,75: largura do quadro a 1× por metro, campo de visão típico da
  lente principal; **valor de partida, a calibrar no aparelho**). Fica entre 1× e o teto (máximo do sensor e
  `SCANNER_MAX_OPENING_ZOOM` = 4×; sem zoom do sensor, 2×), arredondado para cima a 0,1 (a mira enche um pouco mais
  longe, nunca mais perto). Sem a distância mínima ou sem as medidas, abre nos 2× de reserva
  (`SCANNER_DEFAULT_OPENING_ZOOM`). Exemplo (prévia 390×844, quadro 1080×1920): foco mínimo de 12 cm → 2,3×; de
  15 cm → 2,9×; de 20 cm → 3,8×; de 25 cm → teto de 4×. Assim **a mira só fica cheia onde a lente foca**; quando o
  teto impede o zoom necessário, a mira cheia fica mais perto que a distância de leitura, e aí valem o "Muito perto"
  e a dica de distância. O
  detector continua lendo o quadro inteiro em resolução nativa, mas só vale o código que a pessoa vê (ver "Leitura").
- **Nitidez e refoco automático** (`useScannerSharpness`, `focusScore` em `src/lib/camera-sharpness.ts`): a Web não
  informa o estado do foco, então a cada 300 ms o recorte da mira (mesma geometria da prévia: cover e zoom digital)
  é reduzido a 160 px num canvas e medido: variância do Laplaciano dividida pela variância dos tons (não muda com
  brilho nem contraste; imagem sem contraste, desvio < 6, vale 0). Abaixo de `SCANNER_BLUR_SCORE` (0,08, **a calibrar
  no aparelho**) por 1,5 s, a instrução vira "Muito perto: afaste o celular até a imagem ficar nítida."; por 2 s
  sem leitura, o leitor reinicia a busca de foco sozinho no **centro real da mira** (que fica acima do centro da
  prévia, junto com o texto; `useTapToFocus().refocus(ponto)`: o mesmo caminho do toque, prévia → quadro → eixos do
  sensor, e o mesmo `manual` → `continuous`, sem anel), no máximo um a cada 3 s e nunca durante a pinça. Cada
  leitura zera a contagem. O **toque tem prioridade**: tocar (`manualFocus`) zera a contagem, e o automático espera
  enquanto a sequência de foco estiver em curso (`useCameraFocus().busy`, exposto por `useTapToFocus`: reinício
  pendente, volta ao contínuo sendo repetida, tempo no ponto antes da volta ao centro ou qualquer pedido da sequência
  ao track ainda sem resposta, inclusive a volta ao centro e as retentativas). A espera acaba quando a
  volta ao centro é aplicada ou a sequência é cancelada, não por um prazo fixo, então um reinício que o navegador
  roda atrasado não abre brecha para o automático cancelar o ponto escolhido; depois disso, se continuar borrada, ele
  volta.
  Parede lisa também conta como borrada (a dica aparece, sem dano). Sem canvas utilizável, nada dispara.
- **Mensagem embaixo da mira** (`scannerInstruction`), por prioridade: borrada → "Muito perto…"; nenhum código no
  quadro por `SCANNER_HINT_MS` (4 s) → "Não leu? Afaste o celular: esta câmera foca a partir de ~N cm." (N =
  distância mínima arredondada para cima de 5 em 5; sem ela, "Não leu? Afaste um pouco o celular e use o zoom.");
  senão, "Aponte para o código de barras". Troca com `textSwap`; cada quadro com algum código recomeça a espera, e
  com a câmera desligada (painel aberto) volta a instrução normal.
- **Limite da lente única:** ficar a ~7 cm como na câmera nativa só é possível se o Chrome expuser outra traseira
  de foco curto. Trocar de lente (automático ou botão) fica para depois do diagnóstico no aparelho (D1 do plano).
- **Painel de diagnóstico** (`?diagnostico=camera`, `CameraDiagnostics` em
  `src/components/ui/camera/camera-diagnostics.tsx`; também na câmera da foto): caixa em texto mono abaixo da barra
  do topo (`pointer-events-none`, área segura), atualizada a cada 500 ms, com o rótulo da câmera, a resolução
  efetiva, `focusMode` efetivo e os modos, `focusDistance` (atual e faixa), o foco mínimo usado, o zoom do sensor
  (efetivo e faixa), `pointsOfInterest`, as câmeras do `enumerateDevices` por rótulo (`classifyCameras`: traseiras
  identificadas; frontais identificadas ficam de fora; sem orientação no rótulo, numa linha à parte) e, no leitor, o
  zoom de abertura,
  o zoom atual, a nota de nitidez e o tempo do último `detect`. Serve para calibrar `FRAME_WIDTH_PER_METER` e
  `SCANNER_BLUR_SCORE` com números reais; não mostra dado pessoal nem grava nada.
- Região "Escaneador de código de barras" e um `aria-live` que anuncia "Código <x> lido", "Câmera pausada" e "Câmera
  lendo". A máscara é preta sobre a câmera e o texto, branco com sombra (precisam ler sobre qualquer imagem).
- **Leitura** (`useBarcodeScanner`): a mesma abertura da câmera da foto (`openCameraStream(stillWanted, {
  resolution: "scanner" })`): traseira `exact` e, só com `OverconstrainedError`/`NotFoundError`, `ideal` (a webcam do
  desktop continua servindo; permissão negada não tenta de novo), em **1920×1080** (`CAMERA_RESOLUTION.scanner`: sem
  pedido, o Chrome entrega ~640×480 e o leitor recebe poucos pixels por barra; 4K pesaria no ZXing em WASM do iOS) e
  com o acesso ao zoom do sensor (mesmo tratamento de recusa e PTZ bloqueado). Devolve o track ativo (foco e zoom) e
  um laço que chama `detect(video)` com 200 ms de folga depois de cada
  leitura, pulando quadros sem imagem ou com a aba oculta. **Só vale o código visível:** a cada quadro, os códigos
  cujo centro (`boundingBox` do decodificador) fica fora da parte do quadro que a prévia mostra (`visibleFrameRect`:
  o cover e o zoom digital; o zoom do sensor já vem no quadro) são descartados, para nunca abrir o produto de um
  código vizinho que o zoom tirou da tela. Sem a posição do código ou sem a medida da prévia, o código vale. Formatos: EAN-13, EAN-8, UPC-A, UPC-E e Code-128 (QR fica
  de fora: não identifica produto).
- **Decodificador** (`createCodeDetector`): o `BarcodeDetector` nativo quando lê EAN-13 (Chrome no Android); senão, o
  ponyfill `barcode-detector` (MIT, ZXing-C++ em WASM) por `import()` só nesta rota. O `.wasm` é servido pelo app
  (`public/vendor/zxing/zxing_reader.wasm`, por `prepareZXingModule({ overrides: { locateFile } })`), nunca pelo CDN
  padrão da biblioteca. **Ao atualizar `barcode-detector`, copie o `zxing_reader.wasm` da versão nova** (de
  `zxing-wasm/dist/reader/`): o teste compara o SHA-256 do arquivo com `ZXING_WASM_SHA256`.
- **Câmera desligada** fora de uso: os tracks param ao sair da página, com a aba ou o app em segundo plano
  (`visibilitychange`, `pagehide`) e com qualquer painel aberto (a decodificação para junto), e reabrem ao voltar.
- **Sem câmera**, mensagens próprias, todas com "Digitar código": "A câmera só funciona em conexão segura (HTTPS)."
  (sem `isSecureContext`, sem tentar abrir), "Permita o acesso à câmera para escanear." (`NotAllowedError`,
  `SecurityError`), "Nenhuma câmera encontrada." (`NotFoundError`/`OverconstrainedError` também na reserva `ideal`,
  ou sem `getUserMedia`) e
  "Não foi possível abrir a câmera." (os demais).
- **Códigos:** o lido passa por `scannedCode` (`normalizeBarcode`, até 40 caracteres; Code-128 com letras vale). O
  digitado (`TypedBarcodeSheet`, foco no campo ao abrir, botão "Buscar") passa por `typedCode`: só dígitos, de 8 a 14;
  fora disso, "Código inválido". Os dois seguem o mesmo fluxo.
- **Repetição** (`createScanGate`): depois de adicionar ou fechar um painel, o código fica bloqueado até passar 800 ms
  fora do quadro ou 3 s desde o fechamento, o que vier primeiro. Cada código tem seu próprio bloqueio.
- Cada código é procurado na despensa da própria pessoa (`GET /api/despensa/itens?codigo=`, sempre no servidor:
  `staleTime: 0`). Código de outra conta volta vazio e é tratado como desconhecido; nada da outra conta vaza.

### Produto cadastrado (`ScannedItemSheet`)

- Painel inferior no celular (janela a partir de `md`): capa, nome, embalagem ("pacote de 5 kg") e marca, e só a
  quantidade de embalagens a adicionar (`QuantityStepper` com `min` 1: começa em 1, passo de 1, o − para em 1).
- "Adicionar" (`POST /api/despensa/itens/{id}/adicionar`, `{ embalagens > 0, codigo }`) **soma** à quantidade atual
  (2 + 1 = 3): grava só sobre a `versao` lida e sobe a versão; um ajuste confirmado no meio faz a soma ser refeita
  sobre ele (até 3 vezes; depois, 409 `PANTRY_CHANGED`). Soma não finita: 400 `QUANTITY_OVERFLOW`. Item de outra
  pessoa, id inválido ou código que não é o do item: 404. Auditoria `ADICIONAR_EMBALAGENS_DESPENSA` (antes e depois
  com quantidade, embalagem e conteúdo, mais `embalagensAdicionadas` e `codigoEscaneado`).
- Sucesso: "<nome>: +N <embalagens> na despensa" (ex.: "Arroz: +2 pacotes na despensa"), o painel fecha e a câmera
  volta a ler. 404 (removido em outra aba): "Este item não está mais na despensa.", o painel fecha e a próxima
  leitura do código já o trata como desconhecido. Outros erros: a mensagem do servidor, com o painel aberto.

### Produto desconhecido (`ScannedUnknownSheet`)

Painel em tela cheia no celular (janela larga a partir de `md`), "Produto novo" com "Código <x>". A situação vem de
`unknownScanFlow` (envio aberto + código) e a etapa de `unknownScanStep` (o envio), então sair e voltar retoma:

| Situação | Painel |
| --- | --- |
| Sem envio, ou rascunho sem produto escaneado (vazio ou com conteúdo) | Fotos; elas entram nesse rascunho (ou num novo) |
| O envio já é deste código (qualquer etapa) | Retoma a etapa: fotos, "Lendo…", conferência ou erro |
| O envio tem outro código escaneado | Oferece continuar o produto pendente ou, em rascunho/erro, descartar só as fotos dele e seguir com o código atual |
| Lendo, em conferência ou com erro sem código escaneado | Aviso de envio em andamento e "Ir para a despensa" (produtos cadastrados continuam funcionando) |
| Sem agente (e nada a retomar) | "O cadastro por IA ainda não foi configurado…"; só produtos cadastrados |

1. **Fotos:** "Embalagem" e "Rótulo" (`PhotoPicker`, Galeria ou Câmera), pela fila compartilhada
   (`usePhotoUploadQueue`) com `codigoEscaneado` e `papel`. "Ler com IA" só libera com as duas e sem foto subindo;
   o texto do rascunho, se houver, vai junto.
2. **Lendo…** (Pusher ou consulta a cada 3 s, como no envio).
3. **Conferência** no próprio painel: o `ReviewPanel` (`inPanel`, `saveLabel="Adicionar"`), com todos os itens lidos
   (inclusive o conteúdo anterior do rascunho) e as regras de produto escaneado da conferência. Ao salvar: "<nome>
   adicionado à despensa" ou "N itens adicionados à despensa"; o painel fecha e a câmera volta a ler.
4. **Falhas:** "Nenhum item identificado…" (troca as fotos) e "Não foi possível ler o envio." com "Tentar
   novamente".

**Fechar o painel:** sem fotos, fecha sem criar nada; com fotos ainda não lidas (rascunho ou erro), "Descartar as
fotos deste produto?" (`DELETE /api/despensa/envio/escaneado`); lendo ou em conferência, "Descartar a conferência?"
(o envio inteiro, como na despensa). Com fotos subindo, fechar e descartar ficam bloqueados. **Sair sem confirmar**
(aba, app, voltar) mantém o envio com o código: a despensa mostra o aviso e a conferência normal, e reabrir o
escaneador retoma o painel desse produto. A limpeza de 7 dias vale como hoje.

### Envio com produto escaneado

- `pantry_submissions.codigoEscaneado` guarda o código; as fotos do produto têm `papel` (`embalagem` ou `rotulo`) e
  `tipo` = `embalagem` (leitor e conferência não mudam). O DTO leva `escaneado: { codigo } | null` e o `papel` de cada
  foto.
- **Foto** (`POST /api/despensa/envio/fotos` com `codigoEscaneado` e `papel`, só com `tipo` = `embalagem`): entra só
  se o envio não tem outro produto escaneado; grava o código. Outro código: 409 `SCAN_PENDING` ("Termine o produto
  <código> antes…"), inclusive quando outra aba o grava durante o upload (a foto vai para a lixeira).
- **Descartar o produto** (`DELETE /api/despensa/envio/escaneado?id=&revisao=`, rascunho ou erro): numa transação,
  tira só as fotos com `papel`, limpa o código, o aviso de nenhum item e o erro (erro volta a rascunho), sobe a
  `revisao` e registra as fotos em `pantry_storage_trash`. O resto do envio fica. Envio ausente ou alheio: 404. Outra revisão: 409
  `SUBMISSION_CHANGED`; lendo ou em conferência: 409 (ali o descarte é do envio inteiro).
- **Leitura:** o prompt diz que as fotos do produto são de UM mesmo produto, com o código, para virem num item só.
  A proposta única só vem com o código escaneado e 1 embalagem se usar uma das fotos desse produto e o envio contiver
  apenas fotos escaneadas. Sem esse vínculo ou em envio misto, a pessoa precisa confirmar na conferência. A leitura pela
  despensa também vale (só o escaneador exige as duas fotos).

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
6. Os dados do destino ficam. Só os campos vazios (marca, código, conteúdo, cada campo nutricional) são preenchidos.
   Categorias, linhas extras e fotos novas são acrescentadas.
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
  - nada é inventado;
  - entram as categorias e os nomes que a pessoa já usa, com a embalagem de cada um ("Arroz branco (pacote de 5 kg)"),
    para repetir nome e embalagem e a soma funcionar (até 300 itens, os mais recentes).
- **Resposta:** JSON `{ itens }` validado por Zod e convertido em itens da conferência. Ids de foto que não são de
  embalagem deste envio são descartados. Conteúdo pela metade (só valor ou só unidade) vira vazio, para a pessoa
  completar na conferência. Tipo fora da lista, o formato antigo (`unidade`) ou qualquer outro desvio conta como falha
  de leitura.
- O teste do hub "Agentes" (`aiAgentsTester`) confere a disponibilidade e o catálogo, sem gerar nada.

## Rotas

| Método | Caminho | Uso |
| --- | --- | --- |
| `GET` | `/api/despensa/itens?busca=&categorias=&codigo=` | Lista da pessoa (`codigo`: o item com esse código de barras, no máximo um) |
| `POST` | `/api/despensa/itens/{id}/adicionar` | Somar embalagens (`{ embalagens > 0, codigo }`, escaneador) |
| `PATCH`, `DELETE` | `/api/despensa/itens/{id}` | Ajustar a quantidade de embalagens (`{ quantidadeEmbalagens ≥ 0 }`; `{ quantidade }` antigo: 409), remover |
| `POST` | `/api/despensa/itens/{id}/fotos` | Foto nova do item (multipart `foto`), vira a capa (FOM-11) |
| `GET`, `DELETE` | `/api/despensa/itens/{id}/fotos/{fotoId}` | Ver, remover a foto do item (remover: a próxima vira a capa; foto que não está no item: 404 `PHOTO_NOT_FOUND`) |
| `GET` | `/api/despensa/categorias` | Categorias já usadas |
| `GET`, `POST`, `DELETE` | `/api/despensa/envio` | Envio aberto (`null` sem envio); obter ou criar o rascunho da fila de fotos; cancelar (`?id=&revisao=`) |
| `POST` | `/api/despensa/envio/fotos` | Adicionar uma foto |
| `GET`, `DELETE` | `/api/despensa/envio/fotos/{fotoId}` | Ver, remover a foto do envio |
| `POST` | `/api/despensa/envio/ler` | Pedir a leitura do envio mostrado (`{ texto, id, revisao }`, 202; mudou: 409) |
| `POST` | `/api/despensa/envio/salvar` | Salvar a conferência (`{ id, revisao, itens, escaneado }`) |
| `DELETE` | `/api/despensa/envio/escaneado` | Descartar só as fotos do produto escaneado (`?id=&revisao=`) |
| `GET` | `/api/despensa/agente/disponibilidade` | `{ disponivel }` para a tela |
| `GET`, `PUT` | `/api/despensa/agente` | Configuração do agente |
| `GET` | `/api/despensa/camera` | Reconhecimento da câmera para a tela (`pantry.use`): `{ vision: { model } \| null }` |
| `GET`, `PUT` | `/api/despensa/camera/configuracao` | Configuração do reconhecimento (`integrations.view` / `integrations.edit`) |

## Testes

- `__tests__/features/`:
  - `despensa-merge.test.ts`: regras de soma (código, embalagem equivalente, granel, identidade sem a quantidade);
  - `despensa-rules.test.ts`: conteúdo e exibição das embalagens, formato antigo, passo do − / +, normalização,
    schemas e busca com `(`/`[`;
  - `despensa-migration.test.ts`: migração FOM-3 (conversão, idempotência, repetidos, grupo já mesclado e ajuste
    no meio, soma não finita, auditoria pendente e retomada, contagem acumulada, propostas, índices e falha no boot);
  - `despensa-grouping.test.ts`: agrupamento da lista;
  - `despensa-agent.test.ts`: prompt, resposta e modalidade;
  - `despensa-reader.test.ts`: arquivos, `endUser`, reserva e formato;
  - `despensa-submissions.test.ts` (também o produto escaneado: código e papel na foto, `SCAN_PENDING`, descarte só das
    fotos dele, item único na leitura e a marcação no salvar): fotos, leitura, parada, cancelar e salvar (inclusive o mesmo código em dois
    salvamentos e o E11000 que refaz o plano);
  - `despensa-ownership.test.ts`: isolamento entre contas, 404, 403, auditoria e o payload antigo do ajuste (409),
    inclusive a busca por código, o somar e o descarte do produto escaneado de outra pessoa;
  - `despensa-add-packages.test.ts`: somar embalagens (versão, ajuste no meio, 3 conflitos, soma não finita, código
    divergente) e a busca por código;
  - `despensa-scanner.test.ts`: códigos lidos e digitados, bloqueio de repetição, situação e etapa do envio e o
    hash do `.wasm`;
  - `despensa-permission.test.ts`: migração única e seed;
  - `despensa-item-photos.test.ts`: foto do item (capa nova na frente, `versao`, chave, reserva tirada ao gravar,
    auditoria só com contagens, triagem 400 sem Storage, HEIC recusado, item removido no meio apagando a foto, banco
    falhando depois do upload com a reserva apagada só depois do prazo, a disputa entre a rotina e o envio nos dois
    sentidos (rotina primeiro: 409 sem capa; envio primeiro: nada apagado), o objeto criado só depois de a rotina
    terminar (apagado pelo novo registro do 409), a limpeza antiga pausada entre o Storage e o Mongo sem tirar esse
    registro novo e o Storage falhando na limpeza, falha no upload, remover pela lixeira, única
    foto, `PHOTO_NOT_FOUND`, item de outra pessoa 404 e as rotas sem `pantry.use` 403);
  - `despensa-camera-vision-settings.test.ts`: padrão, gravação pela central, desligado, modelo inválido e as
    permissões das duas rotas.
- `__tests__/lib/`:
  - `camera-frame.test.ts`: recorte visível (cover e zoom digital) e ponto tela → quadro;
  - `camera-controls.test.ts`: capacidades do track, constraints de foco (contínuo antes do single-shot, região
    padrão no centro, reinício com `manual` e a distância de foco) e zoom com e sem suporte, lente, resolução (foto e
    leitor) e pedido de zoom, rotação do sensor por plataforma e ângulo da tela e o ponto nos eixos do sensor nos
    quatro ângulos;
  - `camera-vision-region.test.ts`: componente sob a mira, centro fora, cobertura, borda, foto de perto, cantos
    (aceitos e recusados) e o limiar adaptativo;
  - `camera-vision-quality.test.ts`: nitidez, exposição e movimento do conteúdo (inclusive texto esparso sobre papel
    liso, um traço só abaixo de 0,5% do quadro, traço de pontas graduais com ruído, faixas paradas com a exposição
    mudando num quadro pequeno e quadro sem detalhe inconclusivo);
  - `camera-vision-framing.test.ts`: regras de enquadramento, IoU, suavização e o disparo automático (contagem,
    queda, só com análise nova, análise velha, lacuna, suspensão, foto de perto deslizando, sem repetir, rearme);
  - `camera-vision-pipeline.test.ts`: da análise do worker (`analyzeFrame` com o quadro anterior, ruído do sensor
    pseudoaleatório) à decisão, com uma nota de perto de texto esparso, um traço só (menos de 0,5% de detalhe), um
    traço fino e comprido (84×1 px), um traço longo de baixo contraste (200×1 px, tom 140) e um traço longo de pontas
    graduais, cada um deslizando (não dispara) e parado (dispara); embalagens com faixas regulares de médio e de alto
    contraste com tremor de 2 px (dispara) e com deslocamento real (não dispara); e uma embalagem alta com faixas de
    alto contraste e a exposição oscilando 14 tons, parada (dispara) e deslizando (não dispara); e o traço fino de
    84×1 px junto à borda (linha y=3), parado (dispara) e deslizando (não dispara); e uma embalagem com detalhe só na
    borda (linha na coluna x=3 e degradê no topo) e a exposição oscilando 14 tons, parada (dispara) e com a linha
    andando (não dispara);
  - `camera-vision-engine.test.ts` (worker simulado): uma análise por vez entre aberturas, erro liberando o motor, GPU
    lenta trocada pela CPU, GPU que falha ao carregar, o aviso no console quando GPU e CPU falham e, com a GPU lenta,
    a CPU que falha ao carregar (aviso no console e a GPU segue atendendo);
  - `camera-vision-worker.test.ts`: a entrada `load` do `vision.worker.ts` real num escopo de worker clássico, com o
    MediaPipe simulado no contrato do carregador, responde `ready` (o desvio é instalado antes do segmentador) e o
    `importScripts` dos chunks continua funcionando;
  - `camera-vision-worker-loader.test.ts`: worker clássico (o `importScripts` do ES module dá `SyntaxError`) carrega
    o MediaPipe pelo `self.import`, chunk do webpack segue para o `importScripts` original, worker de módulo, segunda
    carga (GPU → CPU) e o contrato do carregador no `vision_bundle.mjs` instalado;
  - `camera-vision-crop.test.ts`: margem, conversão para o quadro, recorte por modo, homografia e warp, escolha do
    delegado, o hash do WASM e dos modelos e nenhuma URL pedida repetindo as da r1.
- `__tests__/components/`:
  - `photo-picker.test.tsx` (inclui `usePhotoInputs`, a Galeria de um arquivo só com `multiple: false` e o percentual);
  - `despensa-item-photo.test.tsx`: foto do item no painel (menu com e sem foto, capa nova na hora saindo do ícone,
    cancelar sem envio, HEIC recusado antes do envio, falha com "Tentar de novo" dentro do painel reenviando o mesmo
    arquivo, painel fechado e reaberto no meio do envio recebendo a capa nova, painel reaberto depois da resposta com a
    releitura da lista pendente já com a capa nova, reaberto pela linha provisória de um filtro ainda carregando,
    resposta atrasada da foto sem desfazer um ajuste de quantidade mais novo (mesmo `updatedAt`, decide a `versao`), indicador e bloqueio de segundo envio, remover
    com confirmação até voltar ao ícone, 404 do item fechando o painel e `PHOTO_NOT_FOUND` só avisando);
  - `camera-capture.test.tsx`: câmera própria sempre na traseira e sem botão de lente, tela cheia (cover e fechar no
    canto com a área segura), barras que não recebem toques fora dos botões (nem os botões durante a saída), mira,
    foto com o recorte da tela (cover, zoom digital e do sensor), pedido do zoom na abertura (e a abertura sem ele,
    inclusive com PTZ bloqueado e câmera comum concedida), pinça, duplo toque, queda para o zoom digital (inclusive
    por cima de um zoom do sensor já aplicado e a volta ao sensor no duplo toque), resposta de zoom de um track
    antigo, foco ao tocar (com e sem suporte, volta à região central; no Android, `manual` → contínuo no ponto
    girado 90° → centro, sem `manual`, toque novo e pinça durante o `manual`, volta com ponto
    recusada, contínuo recusado de novo e as tentativas até ser aceito sem foco por ponto, voltas resolvidas com o modo ainda
    manual, e fechar no meio), resposta atrasada, segunda
    qualidade, aba oculta, reserva nativa e o item do menu; lente exigida (`exact`) e a queda para a câmera
    disponível, foto invalidada ao fechar, retorno de foco (picker e menu), prévia que não reproduz e a saída sem
    interceptar toques;
  - `camera-gestures.test.tsx`: toque, arraste, pinça, duplo toque, toque–pinça–toque e ponteiro cancelado;
  - `responsive-panel.test.tsx` (`ResponsivePanel` e `ConfirmDialog` com `touch`);
  - `despensa-composer.test.tsx`: envio fechado, expandido e retomado, menu Galeria/Câmera e percentual;
  - `despensa-composer-queue.test.tsx`: fila de fotos presa ao rascunho;
  - `despensa-review.test.tsx`: cartões, resumo, ordem calculada uma vez, painel de edição, barra e a tremida quando
    salvar falha;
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
  - `pantry-agent-tab.test.tsx`;
  - `camera-vision.test.tsx` (segmentador mockado): destaque, foto automática recortada com vibração, sem repetir,
    mal enquadrado sem disparo, manual com e sem objeto (na mesma abertura, depois de o destaque sumir com análises
    recentes sem objeto, a foto sai do vídeo de agora), foto de perto (parada e deslizando), foto saída do próprio quadro
    analisado, cópias cheias fechadas, análise que completaria a janela mas chega mais de 1 s depois do
    quadro (cancela, sem vibração nem JPEG), análise atrasada além
    do anel, pinça depois do anel, nota endireitada, pausa na captura e na pinça, movimento reduzido, carregando, sem
    suporte, falhas seguidas e sem configuração;
  - `camera-vision-tab.test.tsx`: aba "Câmera da foto" (modelos, salvar, desligado, erro e somente leitura);
  - `despensa-camera-vision-wiring.test.tsx`: o modelo de `GET /despensa/camera` chegando ao motor pelos atalhos do
    envio fechado, pelo envio expandido e pelo produto desconhecido; cantos só na Nota fiscal; desligado sem carga;
  - `despensa-scanner.test.tsx`: escaneador com câmera e decodificador simulados (overlay, cadastrado, 404,
    desconhecido, retomada, descarte, conferência no painel, repetição, câmera desligada, erros e "Digitar código";
    traseira `exact` em 1080p e a reserva `ideal` só sem a lente);
  - `despensa-scanner-camera.test.tsx`: câmera do escaneador como a da foto (abre em 2× no sensor, no máximo dele ou
    digital, pinça com o fator, duplo toque de volta a 2×, anel e foco ao tocar, overlay que só recebe toques nos
    botões, a dica de distância depois de 4 s sem leitura, a recusa da abertura em 2× (rejeitada ou resolvida com o sensor
    em 1×, inclusive com `step` 1) ficando em 2× digitais, o
    código que o zoom tirou da prévia sem abrir produto e o anel e o fator que não voltam depois de fechar um painel).
- `__tests__/helpers/memory-model.ts` é um modelo Mongoose em memória para os testes de serviço, com índices únicos
  simulados (`memoryModel({ unique })`, E11000).
