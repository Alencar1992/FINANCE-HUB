import { supabase } from "../../lib/supabase";
import { readPages } from "../../lib/read-pages";

export function fetchWishes(ownerId) {
  return readPages(() => supabase.from("wishes")
    .select("*,purchase_card:cards!wishes_purchase_card_id_fkey(name),credit:card_purchases!wishes_credit_purchase_id_fkey(total_amount,installment_count,paid_installments,installment_amount,first_due_date,status),expense:transactions!wishes_transaction_id_fkey(amount,status)")
    .eq("owner_id", ownerId).order("created_at", { ascending: false }));
}

export async function saveWish(ownerId, id, fields, editing) {
  const table = supabase.from("wishes");
  const request = editing ? table.update(fields).eq("id", id).eq("owner_id", ownerId)
    : table.upsert({ id, owner_id: ownerId, ...fields }, { onConflict: "id", ignoreDuplicates: true });
  const result = await request.select("id").maybeSingle();
  if (result.error) throw result.error;
  if (result.data) return result.data.id;
  if (!editing) {
    const { data, error } = await supabase.from("wishes").select("id,description,estimated_amount,target_date,product_url,store_name,image_url,image_source_url,image_credit,gift_recipient")
      .eq("id", id).eq("owner_id", ownerId).maybeSingle();
    if (error) throw error;
    if (data && data.description === fields.description && Number(data.estimated_amount) === fields.estimated_amount &&
        data.target_date === fields.target_date && ["product_url", "store_name", "image_url", "image_source_url", "image_credit", "gift_recipient"].every(key => (data[key] ?? null) === (fields[key] ?? null))) return data.id;
  }
  throw new Error("Não foi possível confirmar este desejo. Confira a lista antes de tentar novamente.");
}

export async function confirmWishPurchase(wishId, fields) {
  const { data, error } = await supabase.rpc("record_wish_purchase", {
    p_id: wishId, p_method: fields.method, p_source: fields.source, p_card_id: fields.cardId,
    p_person_id: fields.personId, p_date: fields.date, p_amount: fields.amount, p_installments: fields.installments,
  });
  if (error || !data) throw error ?? new Error("Compra não confirmada.");
}

export async function repayWish(wishId, source) {
  const { data, error } = await supabase.rpc("repay_wish_reserve", { p_id: wishId, p_source: source });
  if (error || !data) throw error ?? new Error("Reposição não confirmada.");
}

export async function reserveWishOnNext(wishId, amount) {
  const { error } = await supabase.rpc("set_wish_next_hold", { p_id: wishId, p_amount: amount });
  if (error) throw error;
}
