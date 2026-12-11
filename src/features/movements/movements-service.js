import { supabase } from "../../lib/supabase";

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

export function fetchLinkedMovements(ownerId) {
  requireOwnerId(ownerId);
  return Promise.all([
    fetchObligations(ownerId),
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

export function fetchObligations(ownerId, columns = "*") {
  return supabase.from("obligations").select(columns)
    .eq("owner_id", requireOwnerId(ownerId)).neq("status", "cancelled");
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

export function fetchObligationContacts(ownerId) {
  return supabase.from("debtor_contacts").select("display_name,normalized_name,phone")
    .eq("owner_id", requireOwnerId(ownerId));
}

export function settleObligationInstallment(ownerId, obligationId, expectedPaid, amount) {
  return supabase.rpc("settle_obligation_installment", {
    p_owner_id: requireOwnerId(ownerId),
    p_obligation_id: obligationId,
    p_expected_paid_installments: expectedPaid,
    p_expected_amount: amount,
  });
}

export function settleOwnTransaction(ownerId, row) {
  return supabase.rpc("settle_own_transaction", {
    p_owner_id: requireOwnerId(ownerId),
    p_transaction_id: row.id,
    p_expected_amount: row.value,
    p_expected_direction: row.type === "in" ? "income" : "expense",
  });
}

export function updateFinancialMovement(ownerId, sourceType, sourceId, payload) {
  requireOwnerId(ownerId);
  requireSource(sourceType);
  return supabase.rpc("update_financial_movement", {
    p_owner_id: ownerId,
    p_source_type: sourceType,
    p_source_id: sourceId,
    p_payload: payload,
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
