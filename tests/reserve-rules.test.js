import { expect, it } from "vitest";
import { planPayoff, reserveTotals } from "../src/features/reserve/reserve-rules";

it("soma a posição da reserva salarial e os aportes avulsos sem somar os eventos salariais novamente", () => {
  expect(reserveTotals(
    [{ id: "a", name: "Reserva de Poupança", current_amount: "500.01", active: true }, { id: "b", name: "CDB", current_amount: 200, active: true }],
    [{ amount: "60.10", source: "cash" }, { amount: "30.20", source: "external" }],
  )).toEqual({ salaryReserve: 500.01, manual: 90.3, total: 590.31 });
});

it("prioriza os menores saldos e não passa do líquido disponível nem do total da dívida", () => {
  const debts = [{ key: "large", amount: 120 }, { key: "small", amount: 40.11 }];
  const plan = planPayoff(debts, 100, 200);
  expect(plan.items.map(({ key, allocated, remaining }) => [key, allocated, remaining]))
    .toEqual([["small", 40.11, 0], ["large", 59.89, 60.11]]);
  expect(planPayoff(debts, 300, 300)).toMatchObject({ used: 160.11, leftover: 139.89 });
});

it("bloqueia sugestão para líquido desconhecido, e não usa valores negativos", () => {
  const debts = [{ key: "debt", amount: 80 }];
  expect(planPayoff(debts, null, 50)).toBeNull();
  expect(planPayoff(debts, -20, 50)).toMatchObject({ used: 0, leftover: 0 });
  expect(planPayoff([], 100, 50)).toMatchObject({ used: 0, leftover: 50 });
});
