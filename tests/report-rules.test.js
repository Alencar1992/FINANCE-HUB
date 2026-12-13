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
    { id: "duplicate", direction: "payable", status: "open", remaining_amount: 150, total_amount: 150, next_due_date: "2026-12-12" },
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

it("não usa data de lançamento, vencimento ou última baixa como histórico de pagamentos", () => {
  const rows = buildReportRows(data);
  expect(rows.find(row => row.id === "transaction:2")).toMatchObject({ state: "undated", rawDate: null, value: 900 });
  expect(rows.find(row => row.id === "card_purchase:credit")).toMatchObject({ state: "undated", rawDate: null, value: 300 });
  expect(rows.find(row => row.id === "card_purchase:single")).toMatchObject({ state: "realized", rawDate: "2026-12-10" });
  expect(rows.find(row => row.id === "transaction:4")).toBeUndefined();
});

it("concilia apenas vínculos explícitos e separa o histórico parcial do saldo em aberto", () => {
  const rows = buildReportRows(data);
  expect(rows.find(row => row.id === "obligation:duplicate")).toBeUndefined();
  expect(rows.find(row => row.id === "obligation:separate")?.value).toBe(150);
  expect(rows.find(row => row.id === "obligation:partial")?.value).toBe(50);
  expect(rows.find(row => row.id === "obligation:partial:paid")).toMatchObject({ state: "undated", value: 50 });
  expect(summarizeReport(rows)).toMatchObject({ income: 12.15, expense: 100.10, balance: -87.95, pending: 150, payable: 150, receivable: 50, undated: 1250 });
});

it("usa o mesmo recorte no CSV, escapa campos e neutraliza fórmulas", () => {
  const rows = filterReportRows(buildReportRows(data), { start: "2026-12-10", end: "2026-12-10", type: "out", state: "realized", source: "debit_card" });
  expect(rows).toHaveLength(1);
  const csv = reportCsv([{ ...rows[0], name: '  =HYPERLINK("teste")' }]);
  expect(csv).toContain(`"'  =HYPERLINK(""teste"")"`);
  expect(csv).toContain("2026-12-10");
  expect(csv).not.toContain("Recebimento manual");
});

it("preserva uma obrigação se seu lançamento vinculado foi cancelado ou não existe", () => {
  const rows = buildReportRows({
    transactions: [{ id: "tx", status: "cancelled" }],
    obligations: [{ id: "o", description: "Vigente", direction: "payable", status: "overdue", remaining_amount: "50.10", total_amount: 100, next_due_date: "2026-12-10" }],
    customLinks: [{ finance: { transactionId: "tx", obligationId: "o" } }],
  });
  expect(summarizeReport(rows)).toMatchObject({ payable: 50.10, pending: 0, count: 1 });
});

it("não transforma valores ausentes em zero nem aceita datas inválidas como prova de baixa", () => {
  const rows = buildReportRows({ transactions: [
    { id: "missing", status: "pending", transaction_type: "expense", amount: null, transaction_date: "2026-12-12" },
    { id: "wrong", status: "paid", transaction_type: "expense", debit_card_id: "d", amount: 20, transaction_date: "2026-02-30" },
  ] });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ id: "transaction:wrong", state: "undated", rawDate: null, value: 20 });
});

it("mantém o histórico do retroativo fora do realizado e inclui só o saldo aberto em A pagar", () => {
  const debt = getRetroactiveObligation({
    total: 2800.01, installments: 14, firstDueDate: "2026-06-10", today: "2026-12-13",
    paymentHistory: "previous-months",
  });
  const rows = buildReportRows({ obligations: [{ id: "iphone", direction: "payable", installments: 14, ...debt }] });
  expect(summarizeReport(rows)).toMatchObject({ income: 0, expense: 0, payable: 1600.01, undated: 1200 });
  const december = filterReportRows(rows, { start: "2026-12-01", end: "2026-12-31" });
  expect(december).toHaveLength(1);
  expect(december[0]).toMatchObject({ state: "payable", rawDate: "2026-12-10", value: 1600.01 });
});
