import { formatMovementDate, isPendingObligation, mapLinkedMovements } from "../movements/movement-utils";

export const reportStates = {
  realized: "Realizado",
  pending: "Pendente",
  receivable: "A receber",
  payable: "A pagar",
  undated: "Sem data de baixa",
};

export const reportOrigins = {
  transaction: "Movimentações",
  debit_card: "Cartão de débito",
  custom: "Funções personalizadas",
  obligation: "Dívidas",
  card_purchase: "Cartão de crédito",
  subscription_charge: "Streaming",
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const dayFormatter = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const cents = value => value == null || value === "" ? NaN : Math.round(Number(value) * 100);
const amount = value => cents(value) / 100;
const finished = status => status === "paid" || status === "received";
const pending = status => ["pending", "overdue", "open"].includes(status);

function validDay(day) {
  if (!datePattern.test(day ?? "")) return false;
  const date = new Date(day + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

function paymentDay(timestamp) {
  if (!timestamp || !/T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(timestamp)) return null;
  const parsed = new Date(timestamp);
  return Number.isNaN(parsed.getTime()) ? null : dayFormatter.format(parsed);
}

function row(item, id, origin, state, value, rawDate, partial = false) {
  const day = validDay(rawDate) ? rawDate : null;
  return { id, origin, state, name: item.name ?? "Lançamento", cat: item.cat ?? "Outros", type: item.type,
    value: amount(value), rawDate: day, date: day ? formatMovementDate(day) : state === "undated" ? "Sem data de baixa" : "Sem data",
    status: partial ? "Baixa parcial sem data" : reportStates[state], sourceLabel: reportOrigins[origin] };
}

export function buildReportRows({ transactions = [], obligations = [], purchases = [], charges = [], customLinks = [] }) {
  const transactionIds = new Set(transactions.filter(x => pending(x.status) || finished(x.status)).map(x => x.id));
  const customIds = new Set(), linkedDebtIds = new Set();
  for (const entry of customLinks) {
    const link = entry.finance;
    if (!transactionIds.has(link?.transactionId)) continue;
    customIds.add(link.transactionId);
    if (link.obligationId) linkedDebtIds.add(link.obligationId);
  }
  const rows = [];
  for (const transaction of transactions) {
    if (!pending(transaction.status) && !finished(transaction.status)) continue;
    const item = { name: transaction.name, cat: transaction.category, type: transaction.transaction_type === "income" ? "in" : "out" };
    const origin = transaction.debit_card_id ? "debit_card" : customIds.has(transaction.id) ? "custom" : "transaction";
    const id = `transaction:${transaction.id}`;
    const singleDebit = origin === "debit_card" && validDay(transaction.transaction_date);
    if (finished(transaction.status)) {
      rows.push(row(item, id, origin, singleDebit ? "realized" : "undated", transaction.amount, singleDebit ? transaction.transaction_date : null));
    } else {
      rows.push(row(item, id, origin, "pending", transaction.installment_amount ?? transaction.amount,
        transaction.is_installment || transaction.is_recurring ? null : transaction.transaction_date));
    }
  }
  const baseRows = mapLinkedMovements(obligations, purchases, charges);
  const linked = new Map(baseRows.map(item => [`${item.sourceType}:${item.sourceId}`, item]));
  for (const debt of obligations) {
    if (linkedDebtIds.has(debt.id)) continue;
    const id = `obligation:${debt.id}`, item = linked.get(id);
    if (debt.status === "paid") {
      rows.push(row(item, id, "obligation", "undated", debt.total_amount, null));
    } else if (isPendingObligation(debt)) {
      if (amount(debt.remaining_amount) > 0) rows.push(row(item, id, "obligation", debt.direction, debt.remaining_amount, debt.next_due_date));
      const paid = (cents(debt.total_amount) - cents(debt.remaining_amount)) / 100;
      if (debt.paid_installments > 0 && paid > 0) rows.push(row(item, id + ":paid", "obligation", "undated", paid, null, true));
    }
  }
  for (const purchase of purchases) {
    const id = `card_purchase:${purchase.id}`, item = linked.get(id);
    if (purchase.status === "paid") {
      const day = Number(purchase.installment_count) === 1 ? paymentDay(purchase.paid_at) : null;
      rows.push(row(item, id, "card_purchase", day ? "realized" : "undated", purchase.total_amount, day));
    } else if (purchase.status === "open") {
      const total = cents(purchase.total_amount);
      const paid = Math.min(total, cents(purchase.installment_amount) * Number(purchase.paid_installments ?? 0));
      if (total > paid) rows.push(row(item, id, "card_purchase", "payable", (total - paid) / 100, purchase.first_due_date));
      if (paid > 0) rows.push(row(item, id + ":paid", "card_purchase", "undated", paid / 100, null, true));
    }
  }
  for (const charge of charges) {
    const id = `subscription_charge:${charge.id}`, item = linked.get(id);
    if (charge.status === "paid") {
      const day = paymentDay(charge.paid_at);
      rows.push(row(item, id, "subscription_charge", day ? "realized" : "undated", charge.amount, day));
    } else if (pending(charge.status)) {
      rows.push(row(item, id, "subscription_charge", "receivable", charge.amount, charge.due_date));
    }
  }
  return rows.filter(item => Number.isFinite(item.value)).sort((a, b) =>
    (b.rawDate ?? "").localeCompare(a.rawDate ?? "") || a.id.localeCompare(b.id));
}

export function filterReportRows(rows, { start, end, type, state, source }) {
  return rows.filter(item =>
    (!type || item.type === type) && (!state || item.state === state) && (!source || item.origin === source) &&
    (state === "undated" || ((!start || (item.rawDate && item.rawDate >= start)) && (!end || (item.rawDate && item.rawDate <= end)))));
}

export function summarizeReport(rows) {
  const totals = { income: 0, expense: 0, balance: 0, pending: 0, payable: 0, receivable: 0, undated: 0 };
  for (const item of rows) {
    const key = item.state === "realized" ? (item.type === "in" ? "income" : "expense") : item.state;
    totals[key] += cents(item.value);
  }
  totals.balance = totals.income - totals.expense;
  return { ...Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, value / 100])), count: rows.length };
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
