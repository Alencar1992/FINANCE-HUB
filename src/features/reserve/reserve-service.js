import { supabase } from "../../lib/supabase";
import { readPages } from "../../lib/read-pages";
import { collectDebts, fetchExpensePlanHolder } from "../debts/debt-service";
import { fetchDeliveryDays } from "../deliveries/delivery-service";
import { summarizeDeliveries } from "../deliveries/delivery-diary";
import { isSalaryReserve } from "./reserve-rules";

export async function fetchReserve(ownerId) {
  if (!ownerId) throw new Error("Conta não identificada.");
  const [investments, contributions, salaryEvents, withdrawals] = await Promise.all([
    readPages(() => supabase.from("investments").select("id,name,current_amount,active").eq("owner_id", ownerId)),
    readPages(() => supabase.from("reserve_contributions").select("id,amount,source,created_at").eq("owner_id", ownerId)),
    readPages(() => supabase.from("salary_events").select("id,amount,event_type,created_at,investment_id")
      .eq("owner_id", ownerId).in("event_type", ["salary_savings", "advance_savings"])),
    readPages(() => supabase.from("wishes").select("id,purchase_amount,reserve_repayment_id")
      .eq("owner_id", ownerId).eq("funding_source", "reserve")),
  ]);
  const positions = new Set(investments.filter(isSalaryReserve).map(item => item.id));
  const history = [
    ...contributions,
    ...salaryEvents.filter(event => positions.has(event.investment_id)).map(event => ({
      ...event, source: event.event_type === "salary_savings" ? "salary" : "advance",
    })),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  return { investments, contributions, withdrawals, history };
}

export async function addReserveContribution(requestId, amount, source) {
  const { data, error } = await supabase.rpc("add_reserve_contribution", {
    p_request_id: requestId, p_amount: amount, p_source: source,
  });
  if (error || !data) throw error ?? new Error("Aporte não confirmado.");
  return data;
}

export async function fetchPayoffData(ownerId, period) {
  if (!ownerId) throw new Error("Conta não identificada.");
  const { data: config, error } = await fetchExpensePlanHolder(ownerId);
  if (error) throw error;
  if (!config?.holder_id) return null;
  const { data: holder, error: personError } = await supabase.from("debt_people")
    .select("id,name").eq("owner_id", ownerId).eq("id", config.holder_id).maybeSingle();
  if (personError || !holder) throw personError ?? new Error("Titular do plano não encontrado.");
  const [collection, days] = await Promise.all([
    collectDebts(ownerId, holder, { payableOnly: true }),
    fetchDeliveryDays(ownerId, period),
  ]);
  return { holder, debts: collection.items, summary: summarizeDeliveries(days) };
}
