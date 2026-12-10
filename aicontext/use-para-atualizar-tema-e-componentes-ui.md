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

## Componentes

- Base: Shadcn/Radix em `src/components/ui`, mais `list`, `motion`, `feedback`, `form-page` e `wizard`; crie
  wrappers por composição.
- Casca com rail lateral em `src/features/layout`; itens do menu em `src/features/layout/navigation.ts` (`APP_NAV`).
- Telas cheias sem a casca (ex.: o escaneador da despensa) ficam no grupo de rotas `src/app/(tela-cheia)`. As guardas da
  área logada (sessão, aceite dos termos, permissões e tempo real) ficam em `AppAreaGate`
  (`src/features/layout/components/AppAreaGate.tsx`), usado pelos layouts `(app)` e `(tela-cheia)`: toda guarda nova
  entra nele, senão a tela cheia fica sem ela. Cada tela cheia compensa a área segura no próprio elemento.
- Componentes com responsabilidade única, até ~200 linhas. Ícones só de lucide-react; toasts só de sonner.
- Componente de lib sem `"use client"` entra por um wrapper cliente, nunca direto num Server Component.
- Controle deslizante (planejado para a geração de receitas): use o `@radix-ui/react-slider` já instalado.
- Mobile first: o app é pensado primeiro para o celular (360 a 430 px). Todo alvo de toque tem no mínimo 44 px no
  celular (`h-11`, voltando ao tamanho compacto a partir de `md`) e nenhuma ação depende de hover.
- `ResponsivePanel` (`src/components/ui/responsive-panel.tsx`): painel que abre de baixo (`mobile="sheet"`) ou em tela
  cheia (`mobile="fullscreen"`) no celular e vira janela central a partir de `md`, só por classes responsivas (sem
  medir a tela em JS). Cabeçalho e rodapé fixos, corpo que rola, "Fechar" de 44 px e área segura. Use-o para detalhes
  e edição de um item no celular. `initialFocus` (ref opcional) escolhe quem recebe o foco ao abrir (ex.: o campo do
  "Digitar código"); sem ela, vale o padrão do Radix.
- `ConfirmDialog` com `touch`: botões de 44 px e largura toda no celular (sem a prop, nada muda).
- Lacuna registrada: o comentário do `sheet.tsx` cita a seção "Qual padrão usar para cada tipo de conteúdo" deste
  guia, que ainda não existe.

## Estados de tela

- Carregamento com skeleton que acompanha a estrutura final; vazio com ícone + texto + ação; erro com
  "Tentar novamente"; confirmação em ações críticas.

## Animações

- Framer Motion (`src/components/motion`) para entrada/saída e trocas de estado, 150–300 ms, respeitando
  `prefers-reduced-motion`.

## Formulários

- react-hook-form com o mesmo schema Zod da API e mensagens em pt-BR.
