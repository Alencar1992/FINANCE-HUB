# Central de Salário — 5º dia útil

Issue #46. Sábado conta; domingos e feriados não. Quem prefere dia fixo mantém a configuração atual.

Uma prévia calculada só no navegador seria mais simples, mas o cron continuaria usando o dia fixo. A alternativa adotada é calcular a data no Postgres e usar a mesma função na prévia e na automação. O calendário inclui feriados nacionais de data fixa e datas extras cadastradas pela conta (feriados locais ou móveis); a interface explica a cobertura. Sem API externa ou custos.

O modo é opcional, não ativa a automação por si só e não altera adiantamento, salários ou reservas já lançados. A migração é aditiva, com RLS e a chave de idempotência existentes. A prévia usa o mês civil de São Paulo.
