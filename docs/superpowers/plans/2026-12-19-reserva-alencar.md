# Reserva Alencar Implementation Plan

**Issue:** #51, aprovada com duas origens para aportes avulsos.

- [ ] Banco: gravar aporte e (somente na modalidade saldo) saída em uma transação atômica; validar RLS, duplicidade e vínculo. Manter intactos os registros salariais.
- [ ] Interface: mostrar posição da reserva salarial + avulsos, histórico por origem e carteira antiga. Remover indicadores e consultas de taxas.
- [ ] Simulação: usar semana/mês e ganho líquido de Entregas; consultar apenas dívidas a pagar do titular já configurado. Ordenar por menor saldo, limitar ao orçamento e mostrar o que sobra, sem gravar nada.
- [ ] Validar pela reconstrução SQL e por testes de painel/simulação; abrir revisão vinculada à PR #50 e alinhar a migração antes de publicar.
