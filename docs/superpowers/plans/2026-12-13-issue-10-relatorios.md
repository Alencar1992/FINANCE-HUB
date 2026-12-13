# Relatórios — etapa 4.4 da issue #10

**Objetivo:** distinguir caixa realizado com data registrada, pendências de movimentação, valores a receber/a pagar e baixas sem data confirmada, sem mudar os módulos que gravam os dados.

**Regra aprovada:** um registro baixado sem data verificável continua visível, mas fora do realizado do período. Não usar vencimento, cadastro ou última edição como data de baixa. Cartões parcelados legados não têm histórico por parcela; não atribuir o total à data da última baixa. Em débitos à vista, a data da compra registrada é a data do pagamento.

**Abordagem:** manter os serviços de escrita e o painel atual. Consultar as fontes existentes com o filtro de proprietário e sem migração, reaproveitando nomes, categorias e direções de Movimentações. Usar o vínculo explícito de funções personalizadas para que uma obrigação espelhada e sua movimentação entrem uma vez só. Não deduplicar por descrição ou valor. Alternativas rejeitadas: inferir datas (gera falso caixa) ou migrar e reescrever histórico (fora do escopo).

## Etapas e evidências

- [ ] Escrever testes para regras de data, fechamento de cartões parcelados, valores pendentes e vínculo explícito; implementar `buildReportRows`, `filterReportRows` e `summarizeReport` no módulo de relatório.
- [ ] Testar seleção de proprietário e paginação em consultas de leitura a transações, obrigações, cartões, streamings e vínculos de funções personalizadas; sem novas permissões.
- [ ] Implementar os filtros, estados de carregamento/erro recuperável e CSV da mesma seleção da tela; proteger dados textuais contra interpretação como fórmulas em planilhas.
- [ ] Rodar `npm run quality`, validar navegação existente e conferir regressão financeira antes de abrir PR. Manter #10 aberta para os demais itens de arquitetura.
