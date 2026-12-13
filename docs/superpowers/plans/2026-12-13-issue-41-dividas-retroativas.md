# Dívidas retroativas — plano de implementação (#41)

> **Para agentes:** executar em ordem, com teste de regressão primeiro e verificação depois de cada etapa.

**Objetivo:** Cadastrar uma dívida parcelada em andamento sem repetir pagamentos já feitos nem contaminar o caixa.

**Arquitetura:** A prévia e o cadastro usam a mesma regra em `src/features/movements/`. A tabela `obligations` mantém o total, saldo, parcelas pagas e o dia de referência opcional. A próxima baixa reaproveita a atualização condicionada ao proprietário, status, versão e progresso.

**Tecnologias:** React, JavaScript, Vitest, Postgres/Supabase e PGlite.

**Especificação:** [Dívidas parceladas retroativas](../specs/2026-12-13-issue-41-dividas-retroativas-design.md) · [Issue #41](https://github.com/Alencar1992/FINANCE-HUB/issues/41)

## Etapas e testes

1. **Regra financeira — `obligation-schedule.js` e `tests/obligation-schedule.test.js`.** Cobrir `getRetroactiveObligation({ total, installments, firstDueDate, today, paymentHistory })`: em 13/12, a partir de 10/06, a resposta afirmativa baixa 6 de 14 e mantém a parcela de 10/12 pendente e vencida; a resposta negativa inicia em zero; a confirmação explícita precede qualquer baixa. No ajuste manual, rejeitar quantidade vazia, negativa, fracionária ou acima do total. Verificar quitação, virada de ano, fevereiro, dia 31 e centavos da última parcela.
2. **Cadastro — `NewMovementForm.jsx`, `main.jsx` e `movements-service.js`.** Testar em `tests/app-navigation.test.jsx` a prévia e o cadastro nos dois sentidos, sem escrita em `transactions`. Conferir que o ajuste manual prevalece sobre a sugestão, desativar retroativo limpa o progresso, modo normal inicia em zero, tentativa repetida não duplica e uma tentativa com os mesmos dados mas progresso diferente não é confundida com o cadastro anterior. Reutilizar a máscara e o seletor de responsável.
3. **Persistência e baixa — nova migration aditiva, `scripts/validate-schema-reconstruction.mjs`, teste SQL em `supabase/tests/` e teste do serviço.** Guardar `due_day_anchor` como `smallint` opcional limitado a 1–31, sem preencher registros existentes. Testar que a baixa após um fevereiro com referência 31 volta ao dia 31 em março; dívida sem referência continua com a regra atual. Preservar a referência ao editar só a descrição e atualizar ao editar intencionalmente o próximo vencimento. Validar a consistência de contagem/status/saldo em novas dívidas retroativas, a baixa final e o bloqueio entre contas. Revisar a edição existente para que mudanças só de descrição não recalculem parcelas ou saldos. Testar em banco local, sem aplicar migration em produção.
4. **Regressão e entrega — `tests/report-rules.test.js` e `README.md`.** Testar que o saldo aberto entra na direção correta e o valor histórico declarado aparece apenas em Sem data de baixa, fora do caixa. Rodar `npm run quality` e `git diff --check`; registrar na PR o checklist de uso em desktop e celular. Aplicar a migration em produção antes de publicar o frontend, após aprovação específica; em eventual reversão, manter a coluna para preservar os dados registrados.

## Limites

Sem dependências novas, API paga, dados fictícios em produção ou alteração em dados históricos. O primeiro vencimento é referência de calendário, não data de pagamento. Na opção de confirmar meses anteriores, nem mesmo um vencimento anterior ao dia de hoje no mês atual será baixado; para isso, existe o ajuste manual.
