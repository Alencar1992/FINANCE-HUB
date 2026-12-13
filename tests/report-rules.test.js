import { expect, it } from "vitest";
import { buildReportRows, filterReportRows, summarizeReport, reportCsv } from "../src/features/reports/report-rules";
import { getRetroactiveObligation } from "../src/features/movements/obligation-schedule";

const data = {
  transactions: [
    { id: "1", status: "paid", transaction_type: "expense", name: "Compra no débito", debit_card_id: "debit", transaction_date: "2026-12-10", amount: "10.10" },
    { id: "2", status: "received", transaction_type: "income", name: "Recebimento manual", transaction_date: "2026-12-01", amount: 900 },
    { id: "3", status: "pending", transaction_type: "expense", name: "Aluguel", transaction_date: "2026-12-12", amount: 150 },
    { id: "4", status: "cancelled", transaction_type: "income", name: "Cancelado", transaction_date: "2026-12-12", amount: 1800 },
  ],
  obligations: [
    { id: "duplicate", direction: "payable", status: "open", counterparty_name: "Loja", description: "Aluguel", remaining_amount: 150, total_amount: 150, next_due_date: "2026-12-12" },
    { id: "separate", direction: "payable", status: "open", remaining_amount: 150, total_amount: 150, next_due_date: "2026-12-12", counterparty_name: "Loja", description: "Aluguel" },
    { id: "partial", direction: "receivable", status: "open", remaining_amount: 50, total_amount: 100, paid_installments: 1, next_due_date: "2026-12-13", counterparty_name: "Pessoa", description: "Divisão" },
  ],
  purchases: [
    { id: "credit", status: "paid", installment_count: 3, paid_installments: 3, total_amount: 300, installment_amount: 100, paid_at: "2026-12-12T16:00:00Z" },
    { id: "single", status: "paid", installment_count: 1, paid_installments: 1, total_amount: 90, paid_at: "2026-12-11T01:30:00Z" },
  ],
  charges: [{ id: "s", status: "paid", amount: "12.15", paid_at: "2026-12-30T13:00:00Z" }],
  customLinks: [{ finance: { transactionId: "3", obligationId: "duplicate" } }],
};

it("exclui recebidos, pagos, quitados e cancelados, com ou sem data de baixa", () => {
  const rows = buildReportRows(data);
  expect(rows.map(row => row.id).sort()).toEqual(["obligation:duplicate", "obligation:partial", "obligation:separate"]);
});

it("concilia apenas vínculos explícitos e não exporta a parte já baixada", () => {
  const rows = buildReportRows(data);
  expect(rows.find(row => row.id === "transaction:3")).toBeUndefined();
  expect(rows.find(row => row.id === "obligation:duplicate")).toMatchObject({ value: 150, origin: "custom" });
  expect(rows.find(row => row.id === "obligation:separate")?.value).toBe(150);
  expect(rows.find(row => row.id === "obligation:partial")?.value).toBe(50);
  expect(rows.find(row => row.id === "obligation:partial:paid")).toBeUndefined();
  expect(summarizeReport(rows)).toEqual({ payable: 300, receivable: 50, count: 3 });
});

it("usa o mesmo recorte no CSV, escapa campos e neutraliza fórmulas", () => {
  const rows = filterReportRows(buildReportRows(data), { start: "2026-12-12", end: "2026-12-12", state: "payable", source: "custom" });
  expect(rows).toHaveLength(1);
  const csv = reportCsv([{ ...rows[0], name: '  =HYPERLINK("teste")' }]);
  expect(csv).toContain(`"'  =HYPERLINK(""teste"")"`);
  expect(csv).toContain("2026-12-12");
  expect(csv).not.toContain("Recebimento manual");
});

it("preserva uma obrigação se seu lançamento vinculado foi cancelado ou não existe", () => {
  const rows = buildReportRows({
    transactions: [{ id: "tx", status: "cancelled" }],
    obligations: [{ id: "o", description: "Vigente", direction: "payable", status: "overdue", remaining_amount: "50.10", total_amount: 100, next_due_date: "2026-12-10" }],
    customLinks: [{ finance: { transactionId: "tx", obligationId: "o" } }],
  });
  expect(summarizeReport(rows)).toMatchObject({ payable: 50.10, count: 1 });
});

it("não transforma valores ausentes ou zerados em dívidas e separa datas inválidas", () => {
  const rows = buildReportRows({ transactions: [
    { id: "missing", status: "pending", transaction_type: "expense", amount: null, transaction_date: "2026-12-12" },
    { id: "zero", status: "pending", transaction_type: "expense", amount: 0 },
    { id: "wrong", status: "pending", transaction_type: "expense", amount: 20, transaction_date: "2026-02-30" },
  ] });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ id: "transaction:wrong", state: "payable", rawDate: null, value: 20 });
  expect(filterReportRows(rows, { end: "2026-12-31" })).toHaveLength(0);
});

it("mantém o histórico do retroativo fora do realizado e inclui só o saldo aberto em A pagar", () => {
  const debt = getRetroactiveObligation({
    total: 2800.01, installments: 14, firstDueDate: "2026-06-10", today: "2026-12-13",
    paymentHistory: "previous-months",
  });
  const rows = buildReportRows({ obligations: [{ id: "iphone", direction: "payable", installments: 14, ...debt }] });
  expect(summarizeReport(rows)).toEqual({ payable: 1600.01, receivable: 0, count: 1 });
  const december = filterReportRows(rows, { start: "2026-12-01", end: "2026-12-31" });
  expect(december).toHaveLength(1);
  expect(december[0]).toMatchObject({ state: "payable", rawDate: "2026-12-10", value: 1600.01 });
});

it("inclui só o saldo do cartão aberto e a cobrança de streaming que ainda não foi recebida", () => {
  const rows = buildReportRows({
    purchases: [{ id: "card", description: "Compra parcelada", status: "open", installment_amount: 249.99,
      total_amount: 1000, installment_count: 4, paid_installments: 2, first_due_date: "2027-01-05" },
    { id: "settled", description: "Quitada", status: "paid", total_amount: 200 }],
    charges: [{ id: "open", participant_name: "Pessoa", status: "overdue", due_date: "2026-12-05", amount: 16 },
    { id: "paid", status: "paid", amount: 24 }],
  });
  expect(summarizeReport(rows)).toEqual({ payable: 500.02, receivable: 16, count: 2 });
  expect(rows.find(row => row.id === "card_purchase:card")).toMatchObject({ value: 500.02, rawDate: "2027-01-05" });
});

it("prefere o saldo da obrigação ativa quando ela espelha uma movimentação antiga que ainda consta pendente", () => {
  const rows = buildReportRows({
    transactions: [{ id: "mirror", transaction_type: "expense", status: "pending", amount: 300 }],
    obligations: [{ id: "debt", status: "open", direction: "payable", total_amount: 300, remaining_amount: 200 }],
    customLinks: [{ finance: { transactionId: "mirror", obligationId: "debt" } }],
  });
  expect(summarizeReport(rows)).toEqual({ payable: 200, receivable: 0, count: 1 });
  expect(rows[0]).toMatchObject({ id: "obligation:debt", origin: "custom" });
});

it("não reapresenta uma obrigação encerrada por causa de uma movimentação espelhada pendente", () => {
  const rows = buildReportRows({
    transactions: [{ id: "mirror", transaction_type: "expense", status: "pending", amount: 300 }],
    obligations: [{ id: "debt", status: "paid", direction: "payable", total_amount: 300, remaining_amount: 0 }],
    customLinks: [{ finance: { transactionId: "mirror", obligationId: "debt" } }],
  });
  expect(rows).toHaveLength(0);
});
