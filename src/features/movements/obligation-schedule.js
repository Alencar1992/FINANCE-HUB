const dateParts = value => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? value.split("-").map(Number) : null;
};

export const localObligationDate = () => new Date().toLocaleDateString("sv-SE");

export function shiftObligationMonth(iso, offset, anchor) {
  const parts = dateParts(iso);
  if (!parts) return null;
  const [year, month, day] = parts;
  const last = new Date(iso + "T00:00:00Z");
  last.setUTCFullYear(year, month + offset, 0);
  last.setUTCDate(Math.min(anchor ?? day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

export function obligationInstallmentAmount(total, installments) {
  const cents = Math.round(total * 100);
  return (installments === 1 ? cents :
    Math.min(Math.round(cents / installments), Math.floor((cents - 1) / (installments - 1)))) / 100;
}

export function getRetroactiveObligation({
  total, installments, firstDueDate, today = localObligationDate(), paymentHistory, paidInstallments,
}) {
  const initial = dateParts(firstDueDate), now = dateParts(today);
  const cents = Math.round(total * 100);
  if (!initial || !now || firstDueDate > today || !Number.isSafeInteger(cents) || cents > 99999999999999
    || !Number.isInteger(installments) || installments < 2 || installments > 120 || cents < installments) return null;

  let paid = 0;
  if (paymentHistory === "previous-months") {
    const months = (now[0] - initial[0]) * 12 + now[1] - initial[1];
    paid = Math.min(installments, months);
  } else if (paymentHistory === "custom") {
    if (!/^\d+$/.test(String(paidInstallments))) return null;
    paid = Number(paidInstallments);
    if (paid > installments) return null;
  } else if (paymentHistory !== "none") return null;

  const installmentAmount = obligationInstallmentAmount(total, installments);
  const nextDue = paid === installments ? null : shiftObligationMonth(firstDueDate, paid);
  return {
    total_amount: cents / 100,
    installment_amount: installmentAmount,
    paid_installments: paid,
    remaining_amount: nextDue ? (cents - paid * Math.round(installmentAmount * 100)) / 100 : 0,
    next_due_date: nextDue,
    status: !nextDue ? "paid" : nextDue < today ? "overdue" : "open",
    due_day_anchor: initial[2],
  };
}
