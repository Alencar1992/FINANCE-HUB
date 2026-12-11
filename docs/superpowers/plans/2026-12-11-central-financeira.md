# Central Financeira — plano de implementação

> **Para execução:** testes primeiro; cada mudança pertence à issue #10.

**Objetivo:** concluir o fluxo diário prioritário no projeto existente com um único ponto de lançamento e baixa.

**Arquitetura:** reaproveitar o formulário transacional da PR #25, a lista da PR #26, os grupos de cobrança e o editor já existentes. Manter as tabelas existentes como fonte oficial; Relatórios não soma obrigações ao caixa.

**Tecnologia:** React, Vite, Supabase/Postgres, Vitest e PGlite.

**Especificação:** issue #10, etapas 4.2 a 4.4. Alternativas consideradas: reescrever o fluxo ou reaproveitar e reunir as telas no lugar. Escolha: reunir e remover apenas código obsoleto para preservar histórico, cobrança e integrações.

## Restrições

- Sem serviços pagos, alterações em dados de produção ou mudanças diretas em `main`.
- Sem inserir movimentações ao dar baixa em uma obrigação; preservar a separação entre caixa e compromisso.
- A baixa só pode avançar a parcela apresentada e requer sessão MFA e proprietário autorizado.
- Compromissos vinculados a funções personalizadas devem seguir o fluxo do módulo de origem.

## Tarefas e testes

- [ ] Adicionar teste de reconstrução e de baixa repetida, estado obsoleto, resíduo de arredondamento e isolamento; criar a rotina de baixa versionada; executar `npm run test:schema`.
- [ ] Testar Central e atalhos; mover o agrupamento existente para as abas A receber/A pagar, preservar edição/cobrança e retirar a área Calendário; executar os testes de Movimentações.
- [ ] Testar exportação e divisão caixa/pendências; reaproveitar a lista e os ajustes da PR #26, documentar o fluxo; executar `npm run quality`.

## Pontos de revisão

- Clique repetido e tela desatualizada não podem avançar duas parcelas.
- Quitados preservam histórico e não voltam à cobrança.
- Recebíveis e pagáveis não podem virar entradas ou saídas duplicadas.
- Vencimentos continuam disponíveis sem Calendário.
- Atalhos de dashboard e navegação móvel abrem a aba esperada.
