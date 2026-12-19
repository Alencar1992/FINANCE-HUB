# Central de Salário no 5º dia útil Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Exibir e usar a data do quinto dia útil no salário principal.

**Architecture:** O Postgres calcula a data para a prévia e para a rotina transacional em produção. A preferência e datas extras ficam nas configurações existentes da conta.

**Tech Stack:** React, Vitest, Postgres, Supabase, PGlite.

**Spec:** docs/superpowers/specs/2026-12-19-salary-fifth-business-day-design.md

## Global Constraints

Sábado conta; domingos e feriados não. Sem API externa ou custos. Manter dia fixo, adiantamento, RLS e histórico.

## Review Focus

- Mês abre no feriado ou domingo; sábado conta.
- Prévia não substitui dia fixo nem responde com resultado de configuração antiga.
- Data local repetida não conta duas vezes.
- Alterar modo não repete salário ou reserva.
- Banco não permite acesso a configurações de outra conta.

### Task 1: Persistência e data no banco

- [ ] Testar janeiro de 2027 (dia 7), o mesmo mês com feriado em 4/1 (dia 8), agosto de 2027 (dia 6) e mês vigente no processamento.
- [ ] Observar a falha no teste de reconstrução antes da implementação.
- [ ] Adicionar as preferências e `public.salary_fifth_business_day(date, date[])`; reaproveitar na rotina existente.
- [ ] Rerodar reconstrução e checar idempotência e autorização.
- [ ] Versionar em branch da #46.

### Task 2: Central de Salário

- [ ] Testar a opção, retorno ao dia fixo, atualização e falha da prévia.
- [ ] Observar as falhas antes da implementação.
- [ ] Adicionar `SalaryPaymentSchedule` em `src/features/salary/` e integrar no `SalaryModal`; documentar a configuração no README.
- [ ] Rodar `npm run quality` e conferir o diff.
- [ ] Versionar em branch da #46.
