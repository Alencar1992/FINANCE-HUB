# Issue #30 — Gerenciar cartões

O resumo do cartão terá edição de nome, banco, tipo, cor, validade opcional (mês/ano), limite de crédito, fechamento e vencimento da fatura. Não são armazenados número nem código de segurança. Para cartão exclusivamente de débito, os três campos de crédito ficam ocultos. Compras e parcelas existentes não mudam ao editar o cadastro.

O limite usa máscara brasileira: `113010` digitado ou `R$ 1.130,10` colado exibe `1.130,10`. A compra nova escolhe crédito ou débito conforme o cartão: débito gera uma despesa à vista já paga; crédito mantém a fatura existente.

Arquivar é reversível e mantém a possibilidade de dar baixa. Um cartão vazio é excluível com confirmação. A exclusão com histórico exige confirmação reforçada e só remove histórico cancelado sem pagamento ou vínculo com caixa. Dívida aberta ou histórico financeiro efetivo bloqueia a exclusão no banco, que deixa de apagar compras em cascata. Mantém-se o isolamento por proprietário.

Reutilizar o cadastro e a tabela de movimentações custa menos e evita sincronizar duas cópias do débito. Usar apenas proteção na interface não evita perda sob concorrência; o banco é a última barreira.
