export function isOpenObligation(item) {
  return ["open", "overdue"].includes(item.status)
    && Number(item.remaining_amount) > 0
    && Number(item.paid_installments || 0) < Number(item.installments || 1);
}

export function currentObligationAmount(item) {
  const remaining = Number(item.remaining_amount);
  return Number(item.paid_installments || 0) + 1 >= Number(item.installments || 1)
    ? remaining
    : Math.min(remaining, Number(item.installment_amount || remaining));
}

export function contactKey(name) {
  return String(name ?? "").trim().replace(/\s+/g, " ").toLocaleUpperCase("pt-BR");
}

export function groupObligations(items, contacts) {
  const groups = new Map();
  const phones = new Map(contacts.filter(contact => contact.phone)
    .map(contact => [contactKey(contact.display_name), contact.phone]));
  for (const item of items) {
    const key = contactKey(item.counterparty_name);
    const group = groups.get(key) ?? {
      key, name: item.counterparty_name, phone: phones.get(key),
      items: [], total: 0, monthly: 0,
    };
    group.items.push(item);
    if (!group.phone && item.phone) group.phone = item.phone;
    if (isOpenObligation(item)) {
      group.total += Math.round(Number(item.remaining_amount) * 100);
      group.monthly += Math.round(currentObligationAmount(item) * 100);
    }
    groups.set(key, group);
  }
  return Array.from(groups.values(), group => ({
    ...group, total: group.total / 100, monthly: group.monthly / 100,
    items: group.items.sort((a, b) => Number(isOpenObligation(b)) - Number(isOpenObligation(a))
      || (a.next_due_date || "9999").localeCompare(b.next_due_date || "9999")),
  }));
}
