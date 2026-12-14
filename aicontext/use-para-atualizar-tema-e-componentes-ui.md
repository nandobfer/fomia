# Use Para Atualizar Tema e Componentes UI

## Tema

- A paleta inteira sai da primária da integração **Tema** (`deriveTheme` da lib), aplicada no layout raiz
  (`src/features/theme/palette.ts`). Primária de fábrica: laranja `#ea580c` (`DEFAULT_PRIMARY` em
  `src/lib/theme/assets.ts`), provisória até o dono escolher a marca.
- Modos Claro e Escuro por pessoa (`ThemeModeToggle`, cookie `tema-modo`); a variante `dark:` segue o `data-theme`.
- Cores só por tokens (`bg-background`, `bg-card`, `text-muted-foreground`, `bg-primary`, `text-primary-text`,
  `bg-primary-subtle`, `bg-panel`...). Transparência com `bg-primary/15` ou
  `color-mix(in_oklab,var(--primary)_18%,transparent)`. Nunca hex nem `hsl(var(--x))` na interface; cor fixa só com
  par `dark:`. Confira toda tela nova nos dois modos.
- Tokens ligados ao Tailwind em `src/app/globals.css`.

## Marca

- Arquivos de fábrica em `public/brand/`: `logo.svg` (texto claro, modo Escuro), `logo-claro.svg` (texto escuro, modo
  Claro) e `icone.svg` (favicon e menu recolhido). São provisórios: um "F" sobre quadrado laranja e o nome FomIA.
- Logos enviados em `/integracoes` › Tema ficam no Storage S3 (`/api/tema/assets/{logo,logoClaro,icone}`) e valem no
  lugar dos de fábrica. Exiba sempre por `ThemeLogo`.
- `icone.svg` é a fonte única dos ícones de fábrica do app instalado (`modules/pwa.md`): o maskable sai dele na
  geração, com o fundo (primeiro `<rect>`) sem arredondamento. Mantenha o fundo como o primeiro `<rect>` do SVG.
- O logo da casca (menu lateral e cabeçalho do celular) leva à página de apresentação (`/`); "Voltar ao início"
  continua em `/inicio` (`HOME_HREF`).

## App instalável e áreas seguras

- O app roda instalado (PWA, `modules/pwa.md`) com `viewport-fit=cover`: o conteúdo vai até o notch e a barra de
  gestos. Todo elemento que encosta na borda da tela usa as classes de `src/components/ui/safe-area.ts` (casca, gaveta,
  folhas, toasts, barras flutuantes e as páginas fora da casca com `SAFE_AREA_PAGE_*` e `SAFE_AREA_FOOTER_PB_12`). O
  respiro vira `max(<respiro>, env(safe-area-inset-*))`: no navegador comum o inset vale 0 e o visual não muda.
- Menu ou painel preso ao topo limita a altura descontando o inset (ex.: `MOBILE_MENU_MAX_HEIGHT` da landing).
- O topo fixo e o menu do celular da landing usam `LANDING_CONTAINER_SAFE` (respiro lateral ou o notch em paisagem).
- "Instalar app": `InstallAppButton` (`src/features/pwa/install/`) com `render` no estilo de quem usa; só aparece
  quando o navegador pode instalar. Sem banner nem aviso que se repete.

## Componentes

- Base: Shadcn/Radix em `src/components/ui`, mais `list`, `motion`, `feedback`, `form-page` e `wizard`; crie
  wrappers por composição.
- Casca com rail lateral em `src/features/layout`; itens do menu em `src/features/layout/navigation.ts` (`APP_NAV`).
- As guardas da área logada (sessão, aceite dos termos, permissões e tempo real) ficam em `AppAreaGate`
  (`src/features/layout/components/AppAreaGate.tsx`), usado pelo layout `(app)`: toda guarda nova entra nele. Uma tela
  cheia sem a casca (o grupo `(tela-cheia)` saiu com o escaneador na FOM-10) volta a usar o mesmo `AppAreaGate` no
  layout dela e compensa a área segura no próprio elemento.
- Componentes com responsabilidade única, até ~200 linhas. Ícones só de lucide-react; toasts só de sonner.
- Componente de lib sem `"use client"` entra por um wrapper cliente, nunca direto num Server Component.
- Controle deslizante: use o `Slider` de `src/components/ui/slider.tsx` (sobre o `@radix-ui/react-slider`), como o
  `PantryUsageSlider` das Receitas.
- Mobile first: o app é pensado primeiro para o celular (360 a 430 px). Todo alvo de toque tem no mínimo 44 px no
  celular (`h-11`, voltando ao tamanho compacto a partir de `md`) e nenhuma ação depende de hover.
- `ResponsivePanel` (`src/components/ui/responsive-panel.tsx`): painel que abre de baixo (`mobile="sheet"`) ou em tela
  cheia (`mobile="fullscreen"`) no celular e vira janela central a partir de `md`, só por classes responsivas (sem
  medir a tela em JS). Cabeçalho e rodapé fixos, corpo que rola, "Fechar" de 44 px e área segura. Use-o para detalhes
  e edição de um item no celular. `initialFocus` (ref opcional) escolhe quem recebe o foco ao abrir (ex.: o campo do
  "Digitar código"); sem ela, vale o padrão do Radix.
- `ConfirmDialog` com `touch`: botões de 44 px e largura toda no celular (sem a prop, nada muda).
- `useCloseOnBack(open, onClose)` (`src/hooks/useCloseOnBack.ts`): fecha um modal pelo voltar do aparelho (gesto ou
  botão). Aberto, empilha uma entrada marcada com o mesmo endereço e o `history.state` do Next preservado; o voltar a
  tira e fecha; fechado por outro caminho, consome a entrada com `history.back()` só se ela ainda for a do topo.
  Uma entrada por modal: camadas internas (confirmação) não empilham a própria; o `onClose` devolve `false` quando o
  voltar só fechou a camada interna (ou nada, com ação pendente) e a entrada é empilhada de novo — só se o voltar
  chegou à entrada de baixo, marcada ao abrir (`CLOSE_ON_BACK_BASE_KEY`); um salto para outra entrada não escreve nada
  no histórico. Usado pelo modal do
  envio da despensa (FOM-12).
- **FAB (botão flutuante) numa tela da casca:** não use `fixed` dentro do conteúdo — o `motion.main` da casca anima
  com `transform`, que prende um `fixed` ao `main`. Faça a tela uma coluna com a altura útil (`min-h-full`) e ponha o
  FAB num dock no fim, `sticky bottom-4 mt-auto` com `pointer-events-none` (só o botão recebe toque), sem somar a
  área segura (a casca já tem `SAFE_AREA_PADDING`). Exemplo: `SubmissionDock` da despensa. Estado que precisa
  sobreviver ao fechar o modal (texto, uploads) mora no componente do FAB, fora do conteúdo do painel, porque o Radix
  desmonta o conteúdo ao fechar (`forceMount` não serve num diálogo modal: esconderia o resto da tela).
- Lacuna registrada: o comentário do `sheet.tsx` cita a seção "Qual padrão usar para cada tipo de conteúdo" deste
  guia, que ainda não existe.

## Estados de tela

- Carregamento com skeleton que acompanha a estrutura final; vazio com ícone + texto + ação; erro com
  "Tentar novamente"; confirmação em ações críticas.

## Animações

- Framer Motion (`src/components/motion`) para entrada/saída e trocas de estado, 150–300 ms, respeitando
  `prefers-reduced-motion`.
- Vocabulário único (`presets.ts`): `fadeUp` (estados: carregando → erro → vazio → conteúdo), `tabSwap` (abas e
  etapas), `listItem` + `listContainer` (itens de lista), `collapse` (bloco que aparece empurrando o resto: aviso, erro,
  dica), `textSwap` (texto ou contador que troca de valor), `popIn` (selo, chip ou marcador no lugar), `pulse` e
  `shakeOnError` (confirmação e falha) e `PRESS_FEEDBACK_CLASS` (retorno de toque em CSS, só `motion-safe`).
- Helpers (use-os em vez de repetir `AnimatePresence`):
  - `Collapse` / `CollapseItem` (`Collapse.tsx`): bloco condicional ou item de lista com altura; `as="span"` dentro de
    conteúdo de frase (ex.: dentro de `<button>`). O corte (`overflow: hidden`) só vale durante a animação.
  - `PresenceSwap` (`PresenceSwap.tsx`): troca por chave em `mode="popLayout"`: o novo monta na hora (já recebe toque e
    foco) e o anterior sai por cima, fora do fluxo, `inert` e sem toques. `CollapseItem` e as linhas de lista que saem
    também ficam `inert` (e o botão da linha desativado) durante a saída.
    A mesma chave nunca desmonta (use uma chave estável para o que guarda estado, ex.: um formulário).
  - `TextSwap`: texto/contador; só o novo valor entra (sem saída). Dentro de `role="status"`, a região continua e só
    o valor final é anunciado; não use contador rolando (`AnimatedNumber`) em região viva.
  - `AnimatedDetails`: `<details>` nativo; o conteúdo cresce ao abrir e encolhe ao fechar (o fechamento nativo é
    adiado até o fim da animação por um ouvinte no `<summary>`; enquanto encolhe, o conteúdo fica `inert`, fora da ordem
    de foco; novo toque cancela; com movimento reduzido, nada é interceptado).
  - `useShake` / `usePulse` (`useShake.ts`): `ref` + disparo sob demanda (falha de ação, passo do − / +).
- Movimento reduzido: o `MotionConfig reducedMotion="user"` tira deslocamento e escala dos presets; o que muda altura
  ou atrasa a troca (`Collapse`, `PresenceSwap`, `TextSwap`) lê `useReducedMotion()` e troca na hora (`initial={false}`,
  sem `animate`, `exit` nem `transition`); `useShake`/`usePulse` não fazem nada.
- Componentes Radix (Dialog, AlertDialog, Sheet, `ResponsivePanel`, DropdownMenu, ContextMenu, Popover, Select,
  Tooltip) animam por classes do `tw-animate-css` (`data-[state=open]:animate-in`, `fade-in-0`, `zoom-in-95`,
  `slide-in-from-*`), importado no `globals.css`: o Radix espera a animação CSS para desmontar, então foco, Esc e
  `aria-*` não mudam. A regra global `@media (prefers-reduced-motion: reduce)` do `globals.css` desliga `animate-in` e
  `animate-out`. Sem `tw-animate-css` essas classes não fazem nada (painéis e menus abrem secos).
- Saídas do Radix não podem prender toques: o `ResponsivePanel` fechando põe `pointer-events: none` por `style` no
  overlay e no painel (vence o `pointer-events: auto` inline do Radix). Se a pessoa já levou o foco a um controle de
  fora durante a saída, o retorno de foco não o toma de volta. O `Select` real anima só a abertura
  (`SELECT_CONTENT_CLASS`, sem `animate-out`), porque o Radix Select mantém a trava de toques fora dele enquanto o
  conteúdo estiver montado, inclusive na saída: ele desmonta na hora e uma cópia só visual (`aria-hidden`, `inert`, sem
  ids nem toques, `SELECT_EXIT_GHOST_CLASS`, com a mesma rolagem da raiz e do viewport) anima a saída no mesmo lugar e se remove no `animationend` (sem cópia com
  movimento reduzido).
- Painel cujo conteúdo depende de um dado que zera ao fechar (ex.: `item` → `null`) guarda o último dado para continuar
  igual durante a saída (`ReviewItemSheet`), com `key` pela identidade do dado: abrir outro item antes do fim da saída
  monta um editor novo (nada de texto pendente herdado).
- Testes: o dublê `framerMotionMock` (`__tests__/helpers/framer-motion.tsx`) aceita `reducedMotion` e `recordProps`
  (`data-motion` + `motionPropsOf`) para conferir o preset que chega ao nó animado nos dois modos.

## Formulários

- react-hook-form com o mesmo schema Zod da API e mensagens em pt-BR.
