import { supabase } from "../../lib/supabase";
import { readPages } from "../../lib/read-pages";
import { roundMoney } from "../../lib/finance";
import { isPendingObligation, obligationPaymentAmount } from "./movement-utils";
import { localObligationDate, shiftObligationMonth } from "./obligation-schedule";

const sourceConfig = {
  transaction: { table: "transactions", select: "*" },
  obligation: { table: "obligations", select: "*" },
  card_purchase: { table: "card_purchases", select: "*,cards(name,bank)" },
  subscription_charge: {
    table: "subscription_charges",
    select: "*,subscriptions!subscription_charge_owner(name)",
  },
};

const manualFields = {
  obligation: ["direction", "responsible_id", "counterparty_name", "description", "total_amount", "installments",
    "installment_amount", "paid_installments", "remaining_amount", "due_day_anchor", "next_due_date", "status", "category", "notes", "phone"],
  transaction: ["transaction_type", "name", "total_amount", "installment_count", "transaction_date", "category", "notes", "is_recurring", "recurrence_day"],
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
  const keys = manualFields[sourceType];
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
  const retroactive = debt.due_day_anchor != null;
  const nextDate = !final && due ? shiftObligationMonth(due, 1, debt.due_day_anchor) : due;
  const status = final ? "paid" : retroactive && nextDate && nextDate < localObligationDate() ? "overdue" : "open";
  return supabase.from("obligations").update({ paid_installments: paid + 1,
    remaining_amount: final ? 0 : roundMoney(remaining - amount), status,
    // O banco avança o vencimento retroativo a partir da parcela que acabou de ser paga.
    ...(!retroactive && { next_due_date: nextDate }),
    updated_at: new Date().toISOString() })
    .eq("owner_id", ownerId).eq("id", debt.id).eq("paid_installments", paid).eq("updated_at", debt.updated_at)
    .in("status", ["open", "overdue"]).select("id").maybeSingle();
}

export function fetchLinkedMovements(ownerId) {
  requireOwnerId(ownerId);
  return Promise.all(["obligation", "card_purchase", "subscription_charge"].map(sourceType => {
    const { table, select } = requireSource(sourceType);
    return readPages(() => supabase.from(table).select(select).eq("owner_id", ownerId))
      .then(data => ({ data, error: null }), error => ({ data: null, error }));
  }));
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
