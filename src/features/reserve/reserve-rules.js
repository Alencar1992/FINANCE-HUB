import { roundMoney } from "../../lib/finance";

const cents = value => Math.round(roundMoney(value) * 100);
export const isSalaryReserve = row => row.name?.trim().toLowerCase() === "reserva de poupança";

export function reserveTotals(investments, contributions) {
  const salaryReserve = investments.filter(row => row.active && isSalaryReserve(row))
    .reduce((sum, row) => sum + cents(Number(row.current_amount)), 0);
  const manual = contributions.reduce((sum, row) => sum + cents(Number(row.amount)), 0);
  return { salaryReserve: salaryReserve / 100, manual: manual / 100, total: (salaryReserve + manual) / 100 };
}

export function planPayoff(debts, net, requested) {
  if (!Number.isFinite(net) || !Number.isFinite(requested)) return null;
  const budget = Math.max(0, Math.min(cents(net), cents(requested)));
  let left = budget;
  const items = debts.filter(debt => Number.isFinite(debt.amount) && debt.amount > 0)
    .sort((a, b) => cents(a.amount) - cents(b.amount) || a.key.localeCompare(b.key))
    .map(debt => {
      const balance = cents(debt.amount);
      const allocated = Math.min(balance, left);
      left -= allocated;
      return { ...debt, allocated: allocated / 100, remaining: (balance - allocated) / 100 };
    });
  return { items, budget: budget / 100, used: (budget - left) / 100, leftover: left / 100 };
}
