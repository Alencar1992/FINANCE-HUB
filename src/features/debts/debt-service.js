import { supabase } from "../../lib/supabase";
import { readPages } from "../../lib/read-pages";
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

export async function collectDebts(ownerId, person, { payableOnly = false } = {}) {
  const [purchases, obligations] = await Promise.all([
    readPages(() => supabase.from("card_purchases")
      .select("id,responsible_id,status,purchased_by,description,first_due_date,total_amount,paid_installments,installment_count,installment_amount,cards(name)")
      .eq("owner_id", ownerId).eq("responsible_id", person.id).eq("status", "open")),
    readPages(() => {
      const query = supabase.from("obligations")
        .select("id,responsible_id,status,direction,counterparty_name,description,remaining_amount,next_due_date,paid_installments,installments")
        .eq("owner_id", ownerId).eq("responsible_id", person.id).in("status", ["open", "overdue"]);
      return payableOnly ? query.eq("direction", "payable") : query;
    }),
  ]);
  return buildDebtCollection(person, purchases, obligations, { includeLegacyNames: false });
}
