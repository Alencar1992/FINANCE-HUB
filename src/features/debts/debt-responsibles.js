import { calculateCardPayment, roundMoney } from "../../lib/finance";

export const normalizePersonName = value => String(value ?? "").trim().replace(/\s+/g, " ").toUpperCase();

export function activePeople(people, selectedId) {
  return people.filter(person => person.active || person.id === selectedId);
}

export function buildDebtCollection(person, purchases = [], obligations = [], { includeLegacyNames = true } = {}) {
  const installment = (paid, count) => Number(count) > 1 ? `${Math.min(Number(count), Number(paid || 0) + 1)}/${count}` : null;
  const matches = (row, legacyName) => row.responsible_id
    ? row.responsible_id === person.id
    : includeLegacyNames && Boolean(legacyName) && normalizePersonName(legacyName) === normalizePersonName(person.name);
  const items = new Map();

  for (const row of purchases) {
    if (row.status !== "open" || !matches(row, row.purchased_by)) continue;
    const amount = roundMoney(calculateCardPayment([row]).remaining);
    if (!(amount > 0)) continue;
    const key = `card:${row.id}`;
    items.set(key, { key, label: row.description, source: row.cards?.name || "Cartão", amount, due: row.first_due_date, installment: installment(row.paid_installments, row.installment_count) });
  }
  for (const row of obligations) {
    if (!["open", "overdue"].includes(row.status) || !matches(row, row.direction === "receivable" ? row.counterparty_name : null)) continue;
    const amount = Number(row.remaining_amount);
    if (!(amount > 0)) continue;
    const key = `obligation:${row.id}`;
    items.set(key, { key, label: row.description, source: `Dívida direta · ${row.counterparty_name}`, amount, due: row.next_due_date, installment: installment(row.paid_installments, row.installments) });
  }
  const rows = [...items.values()];
  return { items: rows, total: roundMoney(rows.reduce((sum, row) => sum + row.amount, 0)) };
}
