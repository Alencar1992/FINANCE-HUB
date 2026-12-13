import { expect, it } from "vitest";
import { getRetroactiveObligation, shiftObligationMonth } from "../src/features/movements/obligation-schedule";

const iphone = { total: 2800.01, installments: 14, firstDueDate: "2026-06-10", today: "2026-12-13" };

it("só baixa meses anteriores com confirmação e mantém o mês atual aberto, ainda que já vencido", () => {
  expect(getRetroactiveObligation({ ...iphone })).toBeNull();
  expect(getRetroactiveObligation({ ...iphone, paymentHistory: "previous-months" })).toMatchObject({
    total_amount: 2800.01, installment_amount: 200, paid_installments: 6,
    remaining_amount: 1600.01, next_due_date: "2026-12-10", status: "overdue", due_day_anchor: 10,
  });
});

it("mantém todas as parcelas em aberto quando as anteriores não estão pagas", () => {
  expect(getRetroactiveObligation({ ...iphone, paymentHistory: "none" })).toMatchObject({
    paid_installments: 0, remaining_amount: 2800.01, next_due_date: "2026-06-10", status: "overdue",
  });
});

it.each([
  ["0", 0, 2800.01, "2026-06-10", "overdue"],
  ["1", 1, 2600.01, "2026-07-10", "overdue"],
  ["7", 7, 1400.01, "2027-01-10", "open"],
  ["14", 14, 0, null, "paid"],
])("usa a quantidade informada manualmente (%s), sem confundir histórico e saldo", (paid, count, remaining, next, status) => {
  expect(getRetroactiveObligation({ ...iphone, paymentHistory: "custom", paidInstallments: paid }))
    .toMatchObject({ paid_installments: count, remaining_amount: remaining, next_due_date: next, status });
});

it.each(["", "-1", "1.5", "15"])("rejeita quantidade manual inválida: %s", paidInstallments => {
  expect(getRetroactiveObligation({ ...iphone, paymentHistory: "custom", paidInstallments })).toBeNull();
});

it("limita a confirmação anterior à quantidade contratada e rejeita datas inválidas", () => {
  expect(getRetroactiveObligation({ ...iphone, installments: 2, paymentHistory: "previous-months" }))
    .toMatchObject({ paid_installments: 2, remaining_amount: 0, next_due_date: null, status: "paid" });
  expect(getRetroactiveObligation({ ...iphone, firstDueDate: "2026-02-31", paymentHistory: "none" })).toBeNull();
  expect(getRetroactiveObligation({ ...iphone, firstDueDate: "2027-01-10", paymentHistory: "none" })).toBeNull();
});

it("mantém o dia original após fevereiro e sobra ao menos um centavo para a última parcela", () => {
  expect(shiftObligationMonth("2027-01-31", 1)).toBe("2027-02-28");
  expect(shiftObligationMonth("2028-01-31", 1)).toBe("2028-02-29");
  expect(shiftObligationMonth("2028-02-29", 1, 31)).toBe("2028-03-31");
  expect(getRetroactiveObligation({
    total: 0.17, installments: 11, firstDueDate: "2026-12-31", today: "2026-12-31",
    paymentHistory: "custom", paidInstallments: "10",
  })).toMatchObject({ installment_amount: 0.01, remaining_amount: 0.07, next_due_date: "2027-10-31" });
});
