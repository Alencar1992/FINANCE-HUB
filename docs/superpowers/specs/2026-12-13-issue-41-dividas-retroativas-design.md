# Dívidas parceladas retroativas — #41

**Onde:** Movimentações → Novo lançamento → Eu devo ou Me devem → Parcelar este valor → Dívida retroativa.

**Regra:** O primeiro vencimento define o dia de vencimento nos meses seguintes. Perguntar se as parcelas dos meses anteriores ao mês atual estão pagas; só a confirmação marca todas essas parcelas. A parcela do mês atual permanece pendente por padrão, mesmo se o dia do vencimento já passou. O usuário pode corrigir a quantidade de 0 até o total, inclusive se pagou menos ou antecipou alguma parcela. A baixa inicial abrange as primeiras parcelas em ordem. Exemplo: de 14 parcelas, 6 pagas deixam 8 pendentes.

**Prévia:** Exibir parcelas pagas, parcelas restantes, saldo em aberto e próximo vencimento. Se a primeira em aberto já venceu, sinalizar o atraso. Se todas estiverem pagas, exibir Quitada com saldo zero e sem próximo vencimento.

**Abordagens:** Gravar só o próximo vencimento preserva o modelo atual, mas depois de fevereiro não dá para distinguir uma dívida originalmente do dia 28 de uma originalmente do dia 31. A proposta é manter um dia de referência opcional apenas para novos cadastros retroativos. Criar lançamentos individuais para parcelas antigas seria mais invasivo e exigiria datas de pagamento que não foram informadas.

**Escopo e segurança:** Reutilizar a obrigação, a regra de ajuste da última parcela e o cadastro com proteção contra duplo envio. Manter RLS e o isolamento por proprietário. Não criar movimentações de caixa, datas de pagamento ou cobranças. Em Relatórios, o valor já pago aparece em Sem data de baixa. Não preencher a nova referência em dívidas existentes nem alterar os fluxos de cartões, lançamentos não retroativos ou Entregas.

**Mudança explícita de vencimento:** Na edição, o resumo deve chamar a data de próximo vencimento. A edição de outros campos conserva a referência original; trocar o próximo vencimento intencionalmente atualiza o dia de referência dali em diante.
