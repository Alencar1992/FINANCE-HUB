import { supabase } from "../../lib/supabase";
import { roundMoney } from "../../lib/finance";
import { isPendingObligation, obligationPaymentAmount } from "./movement-utils";

const sourceConfig = {
  transaction: { table: "transactions", select: "*" },
  obligation: { table: "obligations", select: "*" },
  card_purchase: { table: "card_purchases", select: "*,cards(name,bank)" },
  subscription_charge: {
    table: "subscription_charges",
    select: "*,subscriptions(name)",
  },
};

function requireOwnerId(ownerId) {
  if (!ownerId) throw new Error("owner_id é obrigatório");
  return ownerId;
}

function requireSource(sourceType) {
  const source = sourceConfig[sourceType];
  if (!source) throw new Error("origem financeira inválida");
  return source;
}

export async function insertManualMovement(sourceType, ownerId, id, row) {
  requireOwnerId(ownerId);
  if (!id || !["transaction", "obligation"].includes(sourceType)) throw new Error("Cadastro financeiro inválido");
  const { table } = requireSource(sourceType);
  const result = await supabase.from(table).upsert({ ...row, owner_id: ownerId, id }, { onConflict: "id", ignoreDuplicates: true }).select("id").maybeSingle();
  if (result.error || result.data) return result;
  const prior = await supabase.from(table).select("*").eq("owner_id", ownerId).eq("id", id).maybeSingle();
  if (prior.error) return prior;
  const keys = sourceType === "obligation" ? ["direction", "responsible_id", "counterparty_name", "description", "total_amount", "installments", "next_due_date", "category", "notes", "phone"] : ["transaction_type", "name", "total_amount", "installment_count", "transaction_date", "category", "notes", "is_recurring", "recurrence_day"];
  const match = prior.data && keys.every(key => String(prior.data[key] ?? "") === String(row[key] ?? ""));
  return match ? { data: { id }, error: null } : { data: null, error: { code: "ATTEMPT_CONFLICT" } };
}

export function settleManualObligation(ownerId, debt) {
  requireOwnerId(ownerId);
  const paid = Number(debt.paid_installments || 0), installments = Number(debt.installments || 1);
  if (!debt.id || !debt.updated_at || !isPendingObligation(debt) || paid >= installments) {
    return Promise.resolve({ data: null, error: { code: "DEBT_CHANGED" } });
  }
  const final = paid + 1 >= installments;
  const remaining = Number(debt.remaining_amount);
  const amount = obligationPaymentAmount(debt);
  const due = debt.next_due_date;
  let nextDate = due;
  if (!final && due) {
    const [year, month, day] = due.split("-").map(Number);
    const next = new Date(Date.UTC(year, month, Math.min(day, new Date(Date.UTC(year, month + 1, 0)).getUTCDate())));
    nextDate = next.toISOString().slice(0, 10);
  }
  return supabase.from("obligations").update({ paid_installments: paid + 1,
    remaining_amount: final ? 0 : roundMoney(remaining - amount), status: final ? "paid" : "open",
    next_due_date: nextDate, updated_at: new Date().toISOString() })
    .eq("owner_id", ownerId).eq("id", debt.id).eq("paid_installments", paid).eq("updated_at", debt.updated_at)
    .in("status", ["open", "overdue"]).select("id").maybeSingle();
}

export function fetchLinkedMovements(ownerId) {
  requireOwnerId(ownerId);
  return Promise.all([
    supabase
      .from("obligations")
      .select("*")
      .eq("owner_id", ownerId)
      .neq("status", "cancelled"),
    supabase
      .from("card_purchases")
      .select("*,cards(name,bank)")
      .eq("owner_id", ownerId),
    supabase
      .from("subscription_charges")
      .select("*,subscriptions(name)")
      .eq("owner_id", ownerId),
  ]);
}

export function fetchMovementSource(ownerId, sourceType, sourceId) {
  requireOwnerId(ownerId);
  const source = requireSource(sourceType);
  return supabase
    .from(source.table)
    .select(source.select)
    .eq("id", sourceId)
    .eq("owner_id", ownerId)
    .single();
}

export function updateFinancialMovement(ownerId, sourceType, sourceId, payload) {
  requireOwnerId(ownerId);
  requireSource(sourceType);
  const { responsible_id: responsibleId, ...financePayload } = payload;
  return supabase.rpc(responsibleId ? "update_debt_movement" : "update_financial_movement", {
    p_owner_id: ownerId,
    p_source_type: sourceType,
    p_source_id: sourceId,
    p_payload: financePayload,
    ...(responsibleId ? { p_responsible_id: responsibleId } : {}),
  });
}

export function removeFinancialMovement(ownerId, sourceType, sourceId) {
  requireOwnerId(ownerId);
  requireSource(sourceType);
  return supabase.rpc("remove_financial_movement", {
    p_owner_id: ownerId,
    p_source_type: sourceType,
    p_source_id: sourceId,
  });
}
