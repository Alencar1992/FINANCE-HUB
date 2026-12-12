import { supabase } from "../../lib/supabase";
import { buildDebtCollection } from "./debt-responsibles";

export const fetchPeople = ownerId => supabase.from("debt_people")
  .select("id,name,active,is_default").eq("owner_id", ownerId).order("name");

export const addDebtPerson = (ownerId, name, isDefault) => supabase.from("debt_people")
  .insert({ owner_id: ownerId, name, is_default: isDefault }).select("id,name,active,is_default").single();

export const addDebtPeople = (ownerId, names, hasDefault) => supabase.from("debt_people")
  .insert(names.map((name, index) => ({ owner_id: ownerId, name, is_default: !hasDefault && index === 0 })));

export const updateDebtPerson = (ownerId, id, change) => supabase.from("debt_people")
  .update(change).eq("owner_id", ownerId).eq("id", id).select("id").single();

export const fetchExpensePlanHolder = ownerId => supabase.from("expense_plan_holder")
  .select("holder_id").eq("owner_id", ownerId).maybeSingle();

export const setExpensePlanHolder = holderId => supabase.rpc("set_expense_plan_holder", { p_holder_id: holderId });

async function readPages(query) {
  const rows = [];
  const size = 500;
  for (let from = 0; ; from += size) {
    const { data, error } = await query().order("id").range(from, from + size - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
  }
}

export async function collectDebts(ownerId, person) {
  const [purchases, obligations] = await Promise.all([
    readPages(() => supabase.from("card_purchases")
      .select("id,responsible_id,status,purchased_by,description,first_due_date,total_amount,paid_installments,installment_count,installment_amount,cards(name)")
      .eq("owner_id", ownerId).eq("responsible_id", person.id).eq("status", "open")),
    readPages(() => supabase.from("obligations")
      .select("id,responsible_id,status,direction,counterparty_name,description,remaining_amount,next_due_date,paid_installments,installments")
      .eq("owner_id", ownerId).eq("responsible_id", person.id).in("status", ["open", "overdue"])),
  ]);
  return buildDebtCollection(person, purchases, obligations, { includeLegacyNames: false });
}
