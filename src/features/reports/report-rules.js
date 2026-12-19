import { formatMovementDate, isPendingObligation, mapLinkedMovements } from "../movements/movement-utils";

export const reportDirections = { payable: "A pagar", receivable: "A receber" };

export const reportOrigins = {
  transaction: "Movimentações",
  custom: "Funções personalizadas",
  obligation: "Dívidas",
  card_purchase: "Cartão de crédito",
  subscription_charge: "Streaming",
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const cents = value => value == null || value === "" ? NaN : Math.round(Number(value) * 100);
const pending = status => ["pending", "overdue", "open"].includes(status);

function validDay(day) {
  if (!datePattern.test(day ?? "")) return false;
  const date = new Date(day + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

function row(item, id, origin, state, value, rawDate) {
  const day = validDay(rawDate) ? rawDate : null;
  return {
    id, origin, state, name: item.name ?? "Lançamento", cat: item.cat ?? "Outros",
    type: state === "receivable" ? "in" : "out", value: cents(value) / 100, rawDate: day,
    date: day ? formatMovementDate(day) : "Sem vencimento",
    status: reportDirections[state], sourceLabel: reportOrigins[origin],
  };
}

export function buildReportRows({ transactions = [], obligations = [], purchases = [], charges = [], customLinks = [] }) {
  const obligationIds = new Set(obligations.map(item => item.id));
  const customTransactionIds = new Set(), customDebtIds = new Set(), mirrors = new Set();
  for (const entry of customLinks) {
    const link = entry.finance;
    if (link?.transactionId) customTransactionIds.add(link.transactionId);
    if (!link?.obligationId || !obligationIds.has(link.obligationId)) continue;
    customDebtIds.add(link.obligationId);
    // A obrigação guarda o saldo real; seu espelho não deve reaparecer nem após a quitação.
    if (link.transactionId) mirrors.add(link.transactionId);
  }
  const rows = [];
  for (const item of transactions) {
    if (!pending(item.status) || item.debit_card_id || mirrors.has(item.id)) continue;
    const state = item.transaction_type === "income" ? "receivable" : "payable";
    rows.push(row({ name: item.name, cat: item.category }, `transaction:${item.id}`,
      customTransactionIds.has(item.id) ? "custom" : "transaction", state,
      item.installment_amount ?? item.amount, item.is_installment || item.is_recurring ? null : item.transaction_date));
  }
  const openDebts = obligations.filter(isPendingObligation);
  const openPurchases = purchases.filter(item => item.status === "open");
  const openCharges = charges.filter(item => pending(item.status));
  const linked = new Map(mapLinkedMovements(openDebts, openPurchases, openCharges).map(item => [`${item.sourceType}:${item.sourceId}`, item]));
  for (const debt of openDebts) {
    const id = `obligation:${debt.id}`;
    rows.push(row(linked.get(id), id, customDebtIds.has(debt.id) ? "custom" : "obligation",
      debt.direction, debt.remaining_amount, debt.next_due_date));
  }
  for (const purchase of openPurchases) {
    const paidCount = Number(purchase.paid_installments ?? 0);
    if (paidCount >= Number(purchase.installment_count)) continue;
    const paidCents = paidCount ? cents(purchase.installment_amount) * paidCount : 0;
    const id = `card_purchase:${purchase.id}`;
    rows.push(row(linked.get(id), id, "card_purchase", "payable",
      (cents(purchase.total_amount) - paidCents) / 100, purchase.first_due_date));
  }
  for (const charge of openCharges) {
    const id = `subscription_charge:${charge.id}`;
    rows.push(row(linked.get(id), id, "subscription_charge", "receivable", charge.amount, charge.due_date));
  }
  return rows.filter(item => Number.isFinite(item.value) && item.value > 0).sort((a, b) =>
    (a.rawDate ?? "9999").localeCompare(b.rawDate ?? "9999") || a.id.localeCompare(b.id));
}

export function filterReportRows(rows, { start, end, state, source }) {
  return rows.filter(item =>
    (!state || item.state === state) && (!source || item.origin === source) &&
    (!start || (item.rawDate && item.rawDate >= start)) && (!end || (item.rawDate && item.rawDate <= end)));
}

export function summarizeReport(rows) {
  const totals = { payable: 0, receivable: 0 };
  for (const item of rows) totals[item.state] += cents(item.value);
  return { payable: totals.payable / 100, receivable: totals.receivable / 100, count: rows.length };
}

function csvText(value) {
  const text = String(value ?? "");
  const safe = /^[\s\u200B\uFEFF]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function reportCsv(rows) {
  return ["Nome,Categoria,Data,Tipo,Valor,Status,Origem", ...rows.map(item => [
    csvText(item.name), csvText(item.cat), item.rawDate ?? "", item.type,
    item.value.toFixed(2), csvText(item.status), csvText(reportOrigins[item.origin]),
  ].join(","))].join("\r\n");
}
