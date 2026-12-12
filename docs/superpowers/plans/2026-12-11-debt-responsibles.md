# Responsáveis e dívidas — implementação da issue #32

**Objetivo:** reunir os gastos do plano e os saldos em aberto por responsável, sem mover dinheiro nem copiar dívidas.

**Arquitetura:** lista privada e compartilhada entre plano, compras e obrigações, com vínculos por identificador. Uma consulta de leitura reúne as origens para a pessoa escolhida; não materializa novos lançamentos. Preferimos consultar as origens a duplicar linhas e sincronizar baixas.

**Spec:** [Issue #32](https://github.com/Alencar1992/FINANCE-HUB/issues/32). React, Supabase e PGlite; sem dependências novas e sem dados pessoais no repositório.

## Fila

- [x] Testar seleção inicial, saldo parcial e nomes legados. Reutilizar o cálculo do cartão.
- [x] Criar migração aditiva: lista isolada por proprietário, padrão e referências compostas por conta. Validar isolamento, sessão anônima e preservação do histórico.
- [x] Aplicar o seletor ao plano, às compras e às dívidas diretas. Manter o credor independente. Permitir “Outros”, cadastro em lote, renomeação e arquivamento sem apagar vínculos.
- [x] Substituir os meses fixos por cadastro de gastos e busca de dívidas sem lançar nem dar baixa. Exibir gastos manuais do responsável em subtotal separado.
- [x] Executar lint, reconstrução do banco, testes de interface automatizados e build.
- [ ] Validar a interface completa no navegador desktop e celular. O navegador conectado não alcançou a prévia local.
- [ ] Publicar somente após revisão da PR e aprovação. Cadastrar nomes iniciais na conta, não na migração nem no código público.

## Decisões de revisão

- Troca de responsável não herda o WhatsApp do devedor anterior; o novo número deve ser informado quando necessário.
- Renomeação vincula registros legados inequivocamente identificados pelo nome anterior, na mesma operação. Dívidas em nome de um credor continuam a exigir atribuição explícita.
- Gastos manuais podem representar a mesma dívida já cadastrada em outra origem. Exibir com subtotal próprio evita inflar o saldo em aberto.
