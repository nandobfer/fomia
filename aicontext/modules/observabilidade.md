# Módulo: Observabilidade

## Estado

**Implementado** em `src/lib/observability/`. O layout e o `register()` do Next usam `isProductionInstance()`:
`NODE_ENV=production`, fora do build e sem `APP_PREVIEW=1`. Não há credencial ou dependência nova.

## Prometheus

O `register()` inicia um servidor HTTP por processo Node. Em produção o Prometheus coleta
`http://fomia-app-1:9464/metrics` pela rede externa `prometheus-network`. Somente `GET /metrics` exato e endereço
remoto do socket `192.168.176.10` (inclusive `::ffff:192.168.176.10`). Outros endereços recebem 403, outros caminhos
404 e outros métodos 405. Cabeçalhos de encaminhamento são ignorados. Se o IP do coletor mudar, ajuste a autorização
e o teste juntos. A porta fica restrita ao Docker; não há rota na aplicação Next.

As séries reiniciam com o processo. CPU acumulada em segundos, RSS, heap usado (bytes) e uptime (segundos) não têm
labels do app. As demais usam apenas `operation`:

- `fomia_operations_total`: operações encerradas, incluindo falhas; `fomia_operation_failures_total`: falhas.
- `fomia_operation_duration_seconds_total`: soma dos tempos, incluindo falhas. Para a média, divida a taxa desse
  contador pela taxa das operações encerradas no mesmo intervalo. `fomia_operations_in_progress`: em curso.
- `pantry_read`, `recipe_create`, `recipe_adjust`: execução completa do agente, incluindo reservas e correções,
  uma vez por chamada. Resultado `erro` e exceções contam como falha. Uma leitura vazia é válida. O tempo exclui a
  espera antes do agente e a persistência posterior.
- `pantry_save`, `receipt_save`, `recipe_cook`: conferência, conclusão de nota e “Cozinhei”, respectivamente.
  Medem o serviço após autorização e validação do corpo; rejeições do serviço contam como falha.

## Umami

`UmamiNavigation` carrega uma vez `https://analytics.nandoburgos.dev/script.js` apenas na origem HTTPS
`fomia.nandoburgos.dev`. Rastreamento automático desligado, sem replay ou identificação. A navegação pelo App Router
envia a página inicial e cada mudança de caminho permitida (`/`, entrada, cadastro, termos, privacidade, início,
despensa, livro e detalhe). Todo detalhe usa `/receitas/detalhe`. Caminhos desconhecidos são ignorados.

Os hooks de mutação emitem, após resposta de sucesso, `despensa-leitura-solicitada`, `despensa-conferencia-salva`,
`despensa-nota-concluida`, `receita-solicitada`, `receita-ajuste-solicitado` e `receita-cozinhada`. Solicitação
representa o aceite do pedido, pois o agente termina em segundo plano. Não há eventos a partir do polling ou Pusher.

Os objetos enviados têm somente site, host, URL canônica fixa, título `FomIA`, referência vazia e, nos eventos,
nome fixo. Nunca incluir dados da conta, conteúdo, IDs, consulta ou fragmento. O layout limita o `Referer` à mesma
origem. Bloqueio do script ou falha do coletor não impede as ações do app.
