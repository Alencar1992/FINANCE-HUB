export const CARD_TYPES = { credit: "Crédito", debit: "Débito", both: "Crédito e débito" };

export function cardPurchaseModes(card) {
  if (!card?.active) return [];
  if (card.card_type === "both") return ["credit", "debit"];
  return [card.card_type === "debit" ? "debit" : "credit"];
}

export function maskCardLimit(value) {
  if (!/^\s*(?:R\$\s*)?[\d.,\s]*$/i.test(value)) return null;
  const digits = value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  if (!digits) return "";
  if (digits.length > 14) return null;
  const padded = digits.padStart(3, "0");
  return `${padded.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${padded.slice(-2)}`;
}

export function nextCardDue(card, now = new Date()) {
  if (card?.due_day == null) return "";
  const dueDay = Number(card.due_day);
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const month = now.getMonth() + (now.getDate() > Math.min(dueDay, lastDay) ? 1 : 0);
  const target = new Date(now.getFullYear(), month, Math.min(dueDay, new Date(now.getFullYear(), month + 1, 0).getDate()));
  return localCardDate(target);
}

export function localCardDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
