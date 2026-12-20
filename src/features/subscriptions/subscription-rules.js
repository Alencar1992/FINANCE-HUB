import { money, parseBRNumber } from "../../lib/finance";

export function financeDate(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

export function isOpenCharge(charge) {
  return charge.status === "pending" || charge.status === "overdue";
}

export function subscriptionReminders(charges, today = financeDate()) {
  const month = today.slice(0, 7) + "-01";
  const [year, monthNumber, day] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const nearMonthEnd = day >= lastDay - 4;
  return charges.filter(charge => isOpenCharge(charge) && charge.reference_month <= month
    && (charge.due_date <= today || nearMonthEnd));
}

export function whatsappNumber(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length === 10 || digits.length === 11 ? "55" + digits : digits;
}

export function subscriptionWhatsApp(charges) {
  const pending = charges.filter(isOpenCharge);
  const phone = whatsappNumber(pending[0]?.phone);
  if (!/^[1-9][0-9]{9,14}$/.test(phone) || pending.some(charge => whatsappNumber(charge.phone) !== phone)) return "";
  const lines = pending.map(charge => {
    const month = new Date(charge.reference_month + "T12:00:00").toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    return `${charge.subscriptions?.name || "Assinatura"} · ${month}: ${money(Number(charge.amount))}`;
  });
  const total = pending.reduce((sum, charge) => sum + Number(charge.amount), 0);
  const message = `Olá, ${pending[0].participant_name}! Segue sua parte das assinaturas em aberto:\n\n${lines.join("\n")}\n\nTotal: ${money(total)}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export function readSubscriptionShares(form, total) {
  const names = form.getAll("participant_name");
  const phones = form.getAll("participant_phone");
  const values = form.getAll("participant_amount");
  const people = names.map((name, index) => ({
    name: String(name).trim(),
    phone: whatsappNumber(phones[index]),
    amount: parseBRNumber(values[index]),
  }));
  if (!people.length || people.some(person => !person.name || !/^[1-9][0-9]{9,14}$/.test(person.phone) || !(person.amount > 0))
    || new Set(people.map(person => person.name.toLocaleLowerCase("pt-BR"))).size !== people.length
    || people.reduce((sum, person) => sum + Math.round(person.amount * 100), 0) > Math.round(total * 100)) return null;
  return people;
}
