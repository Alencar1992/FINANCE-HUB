# Titular fixo de Eliminar despesas — issue #35

**Objetivo:** o plano mostra somente gastos e dívidas em aberto do titular configurado, sem reaproveitar o padrão de outros módulos.

**Spec:** [Issue #35](https://github.com/Alencar1992/FINANCE-HUB/issues/35). A configuração privada guarda um UUID por conta em uma tabela protegida. Não há seleção recorrente na consulta: a tela só pede o titular na configuração inicial. Registros anteriores não são modificados.

- [x] Testar ausência de consulta e totais sem titular, isolamento de gastos, padrão diferente do titular e salvamento brasileiro de valores.
- [x] Adicionar a configuração de uma só pessoa por conta, FK por conta e RLS. Proteger gravações no plano após a definição e verificar a migração com duas contas fictícias.
- [x] Separar configuração da visualização; carregar e gravar gastos só do titular. Reutilizar a coleta da #32 sem duplicar valores.
- [x] Rodar `npm run quality` e preparar branch independente, sem aplicar a migração em produção.
- [ ] Validar a experiência autenticada em desktop/celular antes de publicar.
