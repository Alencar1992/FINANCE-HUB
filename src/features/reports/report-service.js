import { supabase } from "../../lib/supabase";
import { readPages } from "../../lib/read-pages";

const sources = [
  ["transactions", "transactions", "id,name,category,transaction_type,status,amount,installment_amount,transaction_date,is_installment,is_recurring,debit_card_id"],
  ["obligations", "obligations", "id,counterparty_name,description,category,direction,status,total_amount,remaining_amount,installment_amount,installments,paid_installments,next_due_date"],
  ["purchases", "card_purchases", "id,description,purchased_by,first_due_date,paid_at,paid_installments,installment_count,installment_amount,total_amount,status,cards(name)"],
  ["charges", "subscription_charges", "id,participant_name,amount,paid_at,due_date,status,subscriptions(name)"],
  ["customLinks", "custom_module_entries", "id,finance:data->_finance"],
];

export async function fetchReportSources(ownerId, client = supabase) {
  if (!ownerId) throw new Error("Proprietário obrigatório.");
  return Object.fromEntries(await Promise.all(sources.map(async ([key, table, columns]) => [
    key, await readPages(() => client.from(table).select(columns).eq("owner_id", ownerId)),
  ])));
}
