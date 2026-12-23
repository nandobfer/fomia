# Documentação de Contexto para IA — FomIA

Esta pasta concentra as regras de desenvolvimento, as decisões técnicas e o estado verificado do FomIA. O `README.md`
da raiz é voltado a quem usa e opera o projeto; este diretório orienta o desenvolvimento assistido por IA.

O FomIA gera receitas com inteligência artificial a partir da despensa de cada pessoa, respeitando quantidade de
pessoas, restrições alimentares e o quanto ela aceita comprar de ingredientes.

## Estado atual

Página de apresentação em `/`, health check em `/api/health`, contas, permissões, termos, tema, landing e a central
de integrações vindos do template, e os módulos de negócio: a **Minha despensa** (`modules/despensa.md`) e as
**Receitas** com o Agente Chef (`modules/receitas.md`). Módulos novos ganham um arquivo em `modules/` quando forem
implementados.

## Estado da documentação

- **Implementado**: presente em um caminho ativo do código (cobertura de teste informada à parte).
- **Verificado**: observado diretamente no código, configuração ou artefato do repositório.
- **Planejado**: decisão tomada, ainda não implementada.
- **TBD**: depende de decisão ou pesquisa.

Documentação planejada não prova que o código existe.

## Ordem de leitura

1. Este `README.md`.
2. `use-sempre-que-desenvolver.md` em toda alteração de código.
3. `use-diretrizes-do-projeto.md` para arquitetura, dependências, decisão técnica ou o produto planejado.
4. O guia específico da tarefa.
5. Os módulos afetados em `modules/`.

## Guias

| Arquivo | Quando usar |
| --- | --- |
| `use-sempre-que-desenvolver.md` | Toda alteração de código |
| `use-diretrizes-do-projeto.md` | Stack, arquitetura, configuração, decisões técnicas e produto planejado |
| `use-para-atualizar-containers-e-deploy.md` | Dockerfile, Compose, `.env`, porta, banco e deploy |
| `use-para-atualizar-tema-e-componentes-ui.md` | Tema, marca, componentes, animações, formulários e estados de tela |

## Módulos (`modules/`)

| Arquivo | Módulo | Quando consultar |
| --- | --- | --- |
| `modules/base.md` | Base | Health check, apresentação, contas, permissões, central de integrações, configuração e logs |
| `modules/observabilidade.md` | Observabilidade | Prometheus privado, métricas de operações e navegação e eventos do Umami em produção |
| `modules/pwa.md` | App instalável (PWA) | Manifest, ícones do Tema, service worker, página offline, "Instalar app" e áreas seguras |
| `modules/receitas.md` | Receitas | Pedido ao Agente Chef, geração em segundo plano, validação da receita, livro com busca e filtros, versões e ajuste, nota, "Cozinhei" com desconto na despensa e a aba do agente com as restrições |
| `modules/despensa.md` | Minha despensa | Itens da pessoa, envio à IA ("Adicionar produto", "Enviar nota" e texto), código de barras lido na foto, gravar direto, depara da nota, fotos com capa, conferência, regras de soma e o Agente de Despensa |

## Convenções

- `use-sempre-*`: regras de toda tarefa.
- `use-quando-*`: regras de um contexto de desenvolvimento.
- `use-para-*`: procedimento de uma tarefa específica.
- `modules/*`: estado e contrato de um módulo.

## Atualização

Atualize esta documentação no mesmo commit quando houver:

- Módulo novo (crie `modules/<modulo>.md` e registre-o na tabela acima).
- Mudança em rota, contrato, payload, resposta ou status relevante.
- Nova variável de ambiente, dependência de runtime, serviço no Compose ou mudança de porta.
- Mudança de modelo persistido ou migração.
- Decisão arquitetural ou troca de biblioteca.

Detalhes internos sem efeito observável não são documentados. Fix que muda comportamento documentado atualiza a
descrição para o comportamento correto (descreva o funcionamento atual, não o bug).
