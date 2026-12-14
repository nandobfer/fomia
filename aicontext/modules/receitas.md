# Módulo: Receitas

## Estado

**Implementado** (FOM-13). A pessoa faz um **pedido único** ao **Agente Chef** (texto livre opcional, restrições,
porções, quanto usar da despensa e a opção de priorizar o que vence logo). A receita é gerada em segundo plano, validada
antes de gravar e entra no **livro de receitas**, que tem busca, ordem e filtros. Uma receita salva pode ser:

- ajustada pelo chef (cada ajuste cria uma versão; as anteriores podem ser consultadas e restauradas);
- avaliada com 5 estrelas;
- excluída;
- marcada como **cozinhada**, com uma conferência que desconta da despensa.

Não existe edição manual: o conteúdo só muda pelo chef ou ao restaurar uma versão.

## Arquivos

- `src/app/(app)/receitas/page.tsx` (livro + pedido) e `src/app/(app)/receitas/[id]/page.tsx` (detalhe), com
  `requirePagePermission("recipes.use")`.
- `src/app/api/receitas/**`: rotas finas (tabela abaixo).
- `src/features/receitas/`:
  - `constants.ts`: o agente, os limites do pedido, o slider (rótulos e regras), os básicos, as restrições de fábrica, os
    filtros do livro, os eventos e os textos da tela;
  - `schemas.ts`: configuração do chef (com a lista de restrições), pedido, ajuste, restaurar, nota, Cozinhei, filtros
    do livro e a resposta do chef; `restrictionKeyOf` (a chave estável de uma restrição nova);
  - `types.ts`: conteúdo da receita e os DTOs;
  - `validation.ts`: `validateChefAnswer`, a validação da resposta antes de gravar ou exibir;
  - `basics.ts` (`basicOf`), `vocabulary.ts` (a checagem léxica do preparo), `ingredient-match.ts` (referências
    `{iN}`, `sameProduct` e `derivedConsumption`), `drafts.ts` (rascunhos por conta), `expiry.ts` (vencimento no dia de São
    Paulo), `cook-plan.ts` (`suggestedDiscounts`, `planCookDiscount`) e `format.ts` (exibição);
  - `agent/`: definição do agente e o prompt (`buildChefInstructions`, `buildChefPantry`, `buildChefPrompt`);
  - `server/`: configuração do agente, execução do chef com correções (`chef.ts`), pedidos em segundo plano
    (`generations.ts`), livro e versões (`recipes.ts`), Cozinhei (`cooking.ts`), preferências e opções
    (`preferences.ts`), conversões (`dto.ts`), avisos em tempo real (`events.ts`) e a reconciliação (`reconcile.ts`);
  - `hooks/useRecipes.ts` e `components/`: as telas e a aba do agente.
- `src/lib/db/models/Recipe.ts` (`recipes`), `RecipeGeneration.ts` (`recipe_generations`) e `RecipePreference.ts`
  (`recipe_preferences`).
- `src/lib/db/migrations/grant-recipes-permission.ts`.

## Acesso e privacidade

- A permissão `recipes.use` ("Receitas › Usar as minhas receitas") guarda o menu, as duas páginas e todas as rotas,
  exceto a configuração do agente (`integrations.view`/`integrations.edit`).
- A permissão entra **uma única vez**, pela migração `grant-recipes-permission`, em todo perfil que tem `pantry.use`. A
  migração fica registrada em `app_migrations`, então a retirada feita pelo administrador não volta. O Membro de
  fábrica já nasce com ela.
- Toda leitura e escrita filtra pela dona (`userId`). Receita ou pedido de outra pessoa (ou id inválido) responde
  **404**, e a tela de detalhe volta ao livro com o aviso "Esta receita não está mais no seu livro.".

## Agente Chef (Integrações › Agentes)

- `defineAiAgent` com id `agente-chef`. A configuração fica em `ai_feature_settings`, chave `receitas`, no formato
  `aiAgentSettingsSchema` **mais** `restricoes: [{ chave, rotulo }]`.
- A aba "Agente Chef" (`ChefAgentTab`) traz: Ligado, provedor e modelo (só provedores de texto; o JEV é recusado ao
  salvar com 400), reservas, temperatura, máximo de tokens e instruções extras.
- **Restrições e preferências** (`RestrictionListEditor`): incluir, renomear, remover (com confirmação) e reordenar com
  ↑/↓.
  - A chave é um slug gerado ao incluir e não muda ao renomear.
  - Rótulos únicos sem acento nem caixa, de 1 a 40 caracteres, no máximo 30 opções. O mesmo schema vale na tela e na
    rota.
  - Lista de fábrica: Vegetariano, Vegano, Sem glúten, Sem lactose, Gestante, Sem açúcar, Low carb, Pouco sódio, Sem
    frutos do mar e Sem porco.
- Sem `integrations.edit` (`usePermissions().can`): campos desabilitados, sem "Salvar"/"Desfazer" e o aviso "Somente
  leitura: você não tem permissão para editar.".
- O teste do hub "Agentes" (`chefAgentCheck`) confere a disponibilidade sem gerar.
- Limitação registrada: a gravação usa o `persistAgentSettings` da biblioteca, que não aceita token de versão. Dois
  administradores salvando ao mesmo tempo: vale o último.

## Pedido e geração em segundo plano

- **Pedido** (`POST /api/receitas/geracoes`):
  - campos: `{ texto ≤ 1000, restricoes: chaves[], porcoes 1..12, slider 1..5, priorizarVencimento }`;
  - as chaves que o admin removeu são ignoradas. A receita guarda o rótulo da época;
  - responde **202** com o pedido em `processando`, e o chef roda em `runAfterResponse`;
  - a última escolha (restrições como `{ chave, rotulo }`, porções e vencimento) fica em `recipe_preferences`. Uma
    restrição que o admin renomeou ou removeu sai da seleção lembrada (a receita antiga mantém o rótulo da época); na
  tela, a seleção guarda o rótulo marcado e, com o catálogo relido, o chip renomeado ou removido sai da seleção. O
    slider **não** é lembrado e sempre começa em "Apenas itens da despensa";
  - a reserva do pedido e a gravação das preferências (no ajuste: a limpeza do ajuste anterior que falhou) vão numa
    transação, e a execução só é agendada depois do commit: uma falha não deixa pedido `processando` sem execução.
- **Uma geração ou ajuste por vez** por pessoa, garantida pelo índice único parcial
  `recipe_generations_user_processing_unique` (`{ userId }` só com `status: "processando"`). A corrida responde 409
  `RECIPE_GENERATION_BUSY`. Um pedido que falhou **não** bloqueia um novo.
- **Agente indisponível** (desligado, sem provedor de texto ou modelo): o pedido responde 409
  `RECIPE_AGENT_UNAVAILABLE`. Se isso acontece no meio da geração, o pedido vira `erro` sem chamar a IA.
- **Execução** (`processRecipeGeneration`): grava só se o pedido ainda estiver nesta `tentativa`. A disponibilidade
  do agente é conferida antes de chamar a IA e de novo antes de gravar: desligado no meio, a resposta é descartada e o
  pedido vira `erro`.
  - Sucesso, numa transação: cria a receita (v1, origem "gerada") ou grava a versão nova do ajuste (só sobre a
    `versaoBase`) e apaga o pedido.
  - Falha, versão mudada no meio ou erro inesperado: o pedido fica em `erro` com a mensagem da tela.
  - Ajuste de uma receita excluída no meio: o pedido é apagado (a exclusão já o apaga; a tentativa não grava nada).
- **Pedido parado:** `processando` há mais de 15 min vira `erro` ("Tentar novamente"). Conferido na leitura (livro,
  detalhe), antes de um pedido novo e a cada subida (`reconcile-recipe-generations`). Na subida, a reconciliação roda
  dentro do `dbConnect()` e usa a conexão já aberta (chamar `dbConnect()` ali esperaria as próprias migrações). A
  geração tem teto técnico de 10 min (`AbortSignal`).
- **Tentar novamente** (`POST /api/receitas/geracoes/{id}/tentar`, 202): refaz o mesmo pedido. No ajuste, aplica sobre a
  versão atual. Só vale para pedido em `erro` (senão, 409 `RECIPE_GENERATION_NOT_FAILED`).
- **Descartar** (`DELETE /api/receitas/geracoes/{id}`): apaga o pedido em `erro`.
- **Tempo real:** `receitas-geracao-atualizada` (`{ id, status: "pronta" | "erro", receitaId }`) e `receitas-mudou`
  (`{ id, tipo }`) em `private-user-{id}`, com payload mínimo. Sem Pusher, a tela consulta os pedidos a cada 3 s
  enquanto há um em andamento. Com Pusher, a consulta é a cada 15 s, como rede de segurança. Quando um pedido em
  andamento some ou passa a `erro`, o livro e o detalhe da receita são relidos (o aviso "ajustando" vira o de falha).
  No detalhe, o ajuste exibido sai de `resolveAdjust` (`src/features/receitas/adjust-sync.ts`), pelos horários do
  servidor e não pela ordem de chegada ao cache: cada pedido traz `atualizadoEm` (o `updatedAt`) e o detalhe traz
  `lidoEm` (a hora antes de ler o ajuste). Mesmo pedido nos dois: vale o `atualizadoEm` maior; pedido só no detalhe:
  vale a lista apenas se relida depois dele; pedido só na lista: vale se gravado depois de `lidoEm`. A fonte atrasada
  é relida (no máximo 2 vezes por divergência); se a releitura falhar, a decisão não muda e a receita já carregada
  continua na tela (o erro de carregamento só aparece sem nada carregado; o 404 continua voltando ao livro). Perda de
  acesso (401/403) tira a receita da tela mesmo em cache, com "Você não tem mais acesso a esta receita.", até uma
  leitura bem-sucedida (uma falha posterior, como 503, não devolve a receita). O bloqueio fica no cache do TanStack
  Query por conta e receita (`recipeKeys.accessBlock`), então sair e voltar pelo histórico continua bloqueado; 401, 403 e 404 não são repetidos
  automaticamente.

## O chef: prompt, resposta e validação

- **Instruções fixas** (sem data nem ids), mais as instruções extras do admin:
  - cozinheiro amigável e prático;
  - nunca pergunta;
  - respeita restrições, porções, slider, básicos e quantidades;
  - o texto dos passos cita os ingredientes **só pela referência** `{i1}`, `{i2}`… da lista; o app troca a referência
    pelo nome ao gravar;
  - passos numerados; `usa`, se vier, lista exatamente as referências do texto;
  - todo ingrediente com quantidade positiva e medida legível (só "a gosto" dispensa o número);
  - resposta só em JSON.
- **Prompt:**
  - a despensa com referências curtas `D1…Dn`, ordenada pelo vencimento (sem validade por último) e por nome **antes**
    do teto de 300 itens, em duas seções: "Disponíveis" e "Indisponíveis" (em falta ou vencidos);
  - o pedido, os rótulos das restrições, as porções, a posição e a regra do slider, os itens que vencem em até 7 dias
    (quando a opção está ligada) e os básicos;
  - no ajuste, a receita atual (com as referências de agora) e o pedido de ajuste.
- **Resposta:**
  - `{ titulo, descricao, porcoes, tempoPreparoMin, ingredientes: [{ id, nome, quantidade|null, medida, origem, ref?,
    consumoEmbalagens? }], passos: [{ numero, texto, usa }], oQueMudou }`;
  - `origem`: `despensa`, `basico` ou `comprar`;
  - o servidor troca a `ref` pelo `itemId` e guarda também o nome, a embalagem e a validade do item. O ingrediente de
    origem despensa passa a se chamar como o item (nome canônico), na lista e no preparo;
  - a medida conversivel aceita abreviação com pontuação ("g.", "Kg,").
- **Validação** (`validateChefAnswer`). A resposta é recusada quando:
  1. vem fora do schema (inclui quantidade ausente sem "a gosto" e medida vazia);
  2. tem id de ingrediente repetido ou passos fora da ordem 1..n;
  3. uma referência `{iN}` do texto não existe, o `usa` contradiz as referências do texto ou um ingrediente da lista
     não é citado em nenhum passo;
  4. um termo do vocabulário aparece por extenso no texto do passo (fora da lista, ou sem a referência), ou o texto
     livre tem uma palavra que não é de preparo (`preparation-lexicon.ts`: conectivos, verbos de cozinha por radical,
     utensílios, tempo, temperatura, ponto e textura). Assim um ingrediente fora da lista é barrado mesmo fora do
     vocabulário ("queijo ralado", "wasabi"). "Papel-manteiga" conta como utensílio. Preparações que também podem ser
     insumo (massa, molho, caldo, recheio, cobertura, creme, purê) só valem produzidas na receita, de forma explícita:
     "até formar/virar/obter um(a) <preparação>", com ingredientes {iN} antes, na mesma frase, e sem marca de pronto
     como qualificativo da própria preparação — a primeira palavra depois dela, pulando vírgulas e advérbios (já,
     bem, muito, quase e qualquer "-mente": "um caldo, pronto, da jarra", "um caldo já pronto" e "um caldo,
     completamente pronto" são insumo; "pronto para servir/comer" sem "já" é o ponto de serviço do que foi preparado e vale, mas "já pronto" e "pronto
     para usar" continuam insumo; "reserve e use quando estiver pronto" é o ponto do
     preparo e vale). Os três verbos anunciados no prompt são palavras de preparo aceitas ("bata {i1} com {i2} até virar uma massa" vale; "junte também um caldo", "vire um caldo
     pronto", "virando um caldo já pronto" e imperativos como "faça um molho" são insumo). O ponto entre algarismos
     ("12.5 minutos") não separa frases e depois citadas com artigo definido ("junte ao
     caldo"); "adicione caldo" ou "junte um caldo" exigem o ingrediente na lista;
  5. outro nome vem com a origem "básico";
  6. na origem despensa: a `ref` não existe, aponta para **outro produto** (`sameProduct`: todo termo do vocabulário
     no nome do ingrediente precisa aparecer no nome do item, com o termo mais longo valendo — "Farinha de mandioca" não
     liga a "Farinha de trigo"; sem termo conhecido, basta uma palavra do produto em comum; qualificadores de identidade
     do ingrediente — sem lactose, sem glúten, sem açúcar/diet, sem sal, light, integral, desnatado, semidesnatado
     (produtos diferentes entre si; "semi desnatado" e "parcialmente desnatado" contam como semidesnatado), vegano, orgânico, defumado — precisam estar no item: "Leite sem lactose" não liga a "Leite integral"), o item está em falta ou vencido, o consumo
     é ≤ 0 ou a soma do consumo do item passa do disponível. Quando a medida é de peso, volume ou unidades compatível
     com o conteúdo do item, ou o próprio tipo da embalagem ("1 lata"), a fração é **derivada da quantidade exibida**
     (`derivedConsumption`, 600 g de um pacote de 500 g = 1,2) e substitui a informada; com medida caseira, vale a
     informada;
  7. na posição 1 do slider, existe origem "comprar";
  8. na criação, as porções diferem das pedidas; no ajuste, falta `oQueMudou`.
  - **Básicos** (água, sal, óleo, açúcar e pimenta-do-reino, `basicOf`) viram "básico" em silêncio.
  - O vocabulário (`vocabulary.ts`) compara por palavra, sem acento nem caixa e no singular. O termo mais longo vence
    ("creme de leite" não conta como "leite"). Termos genéricos (carne, queijo, massa, molho, caldo, tempero) e
    adjetivos ("clara") ficam de fora para não recusar respostas corretas.
- **Correções:** a resposta recusada volta ao chef com os motivos e a resposta anterior, **até 2 vezes**. Esgotadas,
  o pedido termina com "O chef não conseguiu montar uma receita consistente. Tente de novo." e nada é salvo nem
  alterado.
- **Logs:** só ids, contagens, tentativas e o motivo. Nunca registram o pedido, a resposta do modelo nem o texto dos
  problemas.

## Regras do slider e da despensa

| Posição | Rótulo | Regra |
| --- | --- | --- |
| 1 | "Apenas itens da despensa" | Só itens disponíveis, dentro das quantidades, mais os básicos; nada para comprar (validado) |
| 2 | "Quase tudo da despensa" | Pouquíssimas compras (orientação no prompt) |
| 3 | "Equilibrado" | Mistura despensa e compras |
| 4 | "Compro o que faltar" | Compras livres para completar |
| 5 | "Posso adquirir todos os ingredientes" | Livre para propor o melhor |

- O consumo vem em **fração da embalagem** (`consumoEmbalagens`, ex.: 0,3 bandeja).
- Em todas as posições, a soma por item fica dentro do disponível. O excedente e os itens em falta viram "comprar"
  (nas posições 2 a 5).
- Item vencido é o de `validade` < hoje (dia de São Paulo) e nunca é usado. "Vence em N dias" (de 0 a 7) é calculado
  na exibição, a partir da validade copiada para o ingrediente.

## Receita, versões e livro

- `recipes`:
  - campos: `titulo`/`tituloNormalizado`, `restricoes` (`{ chave, rotulo }` do pedido) e `restricoesChaves`, `pedido`,
    `versaoAtual`, `atual`, `versoes[]` (`numero`, `criadaEm`, `origem`: `gerada`|`ajuste`|`restaurada`,
    `pedidoAjuste`, `restauradaDe`, `oQueMudou`, `conteudo`), `nota` (1–5 ou `null`), `cozinhadaVezes` e
    `ultimaVezCozinhada`;
  - o conteúdo é validado pelo app antes de gravar.
- **Livro** (`GET /api/receitas`):
  - filtros: `busca` (trecho do título, sem acento nem caixa, regex escapada), `ordem` (`recentes` ou `avaliadas`: sem
    nota por último, com desempate por data e id), `nota` (`qualquer`, `sem`, `3`, `4`, `5`) e `restricoes` (todas
    as marcadas, `$all`);
  - páginas de 24, por offset (`pagina`), com a resposta `{ itens, total, proximaPagina }`;
  - na tela, os filtros ficam na URL, com rolagem infinita e "Carregar mais" como reserva.
- **Ajuste** (`POST /api/receitas/{id}/ajustes`):
  - `{ texto ≤ 500, versaoAtual }`. Outra versão responde 409 `RECIPE_CHANGED`;
  - o ajuste novo substitui um ajuste anterior que falhou nessa receita;
  - o resultado vira a versão atual (origem "ajuste", com "o que mudou");
  - se falhar, a versão atual continua e a tela mostra o aviso com "Tentar novamente".
- **Versões:** `GET /api/receitas/{id}/versoes/{numero}` devolve a versão (somente leitura).
- **Restaurar** (`POST …/versoes/{numero}/restaurar`):
  - `{ versaoAtual }` com o filtro na própria gravação. Outra versão responde 409 `RECIPE_CHANGED`; ajuste em
    andamento, 409 `RECIPE_ADJUST_IN_PROGRESS`;
  - cria uma versão **nova** (origem "restaurada", "Versão N restaurada.") e nada é apagado.
- **Nota** (`PUT /api/receitas/{id}/nota`, `{ nota: 1..5 }`): uma por receita, alterável, sem remoção.
- **Excluir** (`DELETE /api/receitas/{id}`): numa transação, apaga a receita (versões e nota) e todos os pedidos dela,
  com falha ou em andamento. O ajuste em andamento perde a tentativa e não grava nada ao terminar.

## Cozinhei esta receita

- `GET /api/receitas/{id}/cozinhar` monta a conferência `{ versaoAtual, itens }`:
  - uma linha por item da despensa usado (os ingredientes do mesmo item somados);
  - cada linha traz o desconto sugerido, a exibição atual ("1 bandeja de 1 kg") e a `versao`;
  - item que saiu da despensa aparece `indisponivel`;
  - básicos e compras ficam fora.
- `POST` `{ versaoAtual, itens: [{ itemId, versao, desconto ≥ 0 }] }`:
  - a conferência de outra versão da receita (restaurada ou ajustada em outra aba) responde 409 `RECIPE_CHANGED`
    sem descontar nada; a versão também vai no filtro da contagem, na mesma transação. A tela relê a conferência;
  - os itens desmarcados não são enviados; item que não é da receita responde 400;
  - numa transação: cada item fica com `quantidade = max(0, q − d)` (0 = "Em falta") e `$inc versao`, só sobre a
    `versao` lida, e a receita ganha `cozinhadaVezes + 1` e `ultimaVezCozinhada`;
  - qualquer `versao` diferente desfaz tudo e responde 409 `PANTRY_CHANGED`. A tela relê a conferência (os valores
    voltam ao sugerido);
  - item removido fica fora e é avisado.
- A receita pode ser cozinhada várias vezes e mostra "Cozinhada N vezes · última em dd/mm".

## Auditoria

Entidade `Receita`. Nada do texto do pedido nem do conteúdo da receita entra na auditoria; só números e chaves.

- `GERAR_RECEITA`: versão, porções, slider, chaves das restrições, nº de ingredientes e tentativas;
- `AJUSTAR_RECEITA`: versões antes e depois;
- `RESTAURAR_VERSAO_RECEITA`;
- `EXCLUIR_RECEITA`: título, versões, nota e vezes cozinhada;
- `AVALIAR_RECEITA`: antes e depois, só quando a nota muda;
- `COZINHAR_RECEITA`: cada item com antes, depois e o descontado, mais o número de indisponíveis.

A configuração do agente é auditada pela biblioteca (`FeatureIA`).

## Tela

Mobile first (360 a 430 px), centralizada (`max-w-3xl`, `lg:max-w-5xl`), alvos de 44 px no celular, nada depende de
hover e só tokens do Tema. As cores fixas do selo "Comprar" e do "vence em N dias" têm par `dark:`.

- **Receitas (`ReceitasScreen`):**
  - cabeçalho;
  - o pedido (`RecipeComposer`), com cara de conversa:
    - "O que você está com vontade de comer?" e o placeholder de exemplo;
    - Enter envia e Shift+Enter quebra a linha (`enterKeyHint="send"`);
    - botão redondo "Pedir receita ao chef" e contador a partir de 900 caracteres;
    - rascunho no `localStorage` isolado pela conta (`fomia:receitas:<userId>:pedido`), apagado quando o pedido é
      aceito; o logout apaga todos os rascunhos das Receitas (`clearRecipeDrafts`, `src/features/receitas/drafts.ts`),
      sem nunca impedir o `signOut` (com o `localStorage` bloqueado, a limpeza não lança);
  - "Preferências" recolhíveis, com o resumo: chips de restrição (a última escolha marcada), porções (− / +), o slider
    (`PantryUsageSlider`, com o rótulo atual em destaque e os extremos abaixo) e o switch de vencimento. O slider e o
    switch têm área de toque de 44 px de altura no celular (a raiz do slider e um pseudo-elemento no switch);
  - bloqueios: geração em andamento ("Aguarde: o chef está preparando uma receita.") e agente indisponível (o aviso da
    especificação; o link "Configurar o Agente Chef" para `/integracoes/ia?aba=agente-chef` só com
    `integrations.view`). Com o agente indisponível, o livro continua funcionando;
  - livro (`RecipeBook`):
    - busca, ordem em chips e "Filtros" recolhíveis (nota e restrições);
    - os pedidos ("Gerando…" ou "Não foi possível gerar" com "Tentar novamente"/"Descartar") no topo da grade;
    - os cards com título, resumo, data, porções, tempo, estrelas e "Cozinhada N vezes";
    - estados: vazio ("Peça sua primeira receita ao chef", com foco no campo), skeleton, erro com "Tentar novamente" e
      "Nenhuma receita encontrada" com "Limpar filtros" (também quando há cards de pedido na tela);
    - receita pronta: toast "Receita pronta: <título>" com "Abrir".
- **Detalhe (`RecipeDetailScreen`):**
  - "Livro de receitas" para voltar;
  - título, resumo, selos de porções, tempo e restrições, estrelas (`RatingStars`: "Avaliar com N estrelas",
    `aria-pressed`) e "Cozinhada N vezes";
  - avisos de ajuste (em andamento; com falha, com "Tentar novamente"/"Dispensar") e "O que mudou" em destaque;
  - ingredientes (`RecipeContentView`): quantidade e medida em destaque, selo de origem e "vence em N dias"; tocar
    marca como separado. Modo de preparo em cartões numerados; tocar marca o passo como feito. Os dois valem só nesta
    visita;
  - barra de ações em fluxo (`sticky bottom-4`): "Cozinhei", "Pedir ajuste" e o menu com "Versões anteriores (N)" e
    "Excluir receita".
- **Painéis (`ResponsivePanel`):**
  - `AdjustPanel`: texto ≤ 500, sugestões de um toque e rascunho por conta e receita
    (`fomia:receitas:<userId>:ajuste:<id>`);
  - `VersionsPanel`: lista de versões → versão somente leitura com "Restaurar esta versão";
  - `CookReviewPanel`: marcar/desmarcar, desconto editável e "Fica: …"/"Fica em falta".
  - A exclusão usa `ConfirmDialog` ("Excluir <título> do seu livro de receitas?").
- **Animações:** presets (`fadeUp`, `listItem`, `tabSwap`, `Collapse`, `TextSwap`, `PRESS_FEEDBACK_CLASS`); com
  movimento reduzido, tudo na hora.
- **Pendência de conferência visual:** os modos Claro e Escuro e as larguras de 360 px a desktop não foram vistos num
  navegador nesta entrega. Confira na prévia.

## Testes

- `__tests__/features/receitas-validation.test.ts`: validação da resposta, básicos, vocabulário, vencimento, formatos
  e o plano do desconto.
- `__tests__/features/receitas-chef.test.ts`: correções (1ª, 2ª, esgotadas), reserva, logs sem conteúdo e o prompt
  (indisponíveis, ordem antes do teto).
- `__tests__/features/receitas-agent-settings.test.ts`: JEV recusado, lista de fábrica, restrições gravadas e
  validadas.
- `__tests__/features/receitas-generations.test.ts`: 202 e criação, uma por vez (409), falha sem bloquear, tentar e
  descartar, agente indisponível, pedido parado, ajuste com versão, conflito, receita excluída, preferências e 404.
- `__tests__/features/receitas-recipes.test.ts`: busca, ordens, filtros e páginas; restaurar; nota; excluir; 404 em
  tudo; Cozinhei (sugerido, desconto até 0, repetir, 409 sem gravar, item removido).
- `__tests__/features/receitas-permission.test.ts`: a migração uma única vez e o Membro.
- `__tests__/features/receitas-adjust-sync.test.ts`: a escolha do ajuste exibido entre detalhe e lista de pedidos.
- `__tests__/components/logout-button.test.tsx`: o logout apaga os rascunhos e segue com o `localStorage` bloqueado.
- `__tests__/lib/db-connect-migrations.test.ts`: `dbConnect()` termina com a reconciliação das gerações na subida.
- `__tests__/components/receitas-screen.test.tsx`, `receitas-detail.test.tsx` e `chef-agent-tab.test.tsx`: as telas.
