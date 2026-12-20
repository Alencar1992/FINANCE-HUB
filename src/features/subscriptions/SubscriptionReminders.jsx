import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { money } from "../../lib/finance";
import { financeDate, subscriptionReminders } from "./subscription-rules";
import "./subscription-reminders.css";

export function SubscriptionReminders({ ownerId, onOpen }) {
  const [charges, setCharges] = useState([]);
  useEffect(() => {
    let active = true;
    let revision = 0;
    async function refresh() {
      const request = ++revision;
      const today = financeDate();
      const { data, error } = await supabase.from("subscription_charges")
        .select("id,participant_name,amount,status,reference_month,due_date,subscriptions!subscription_charge_owner(name)")
        .eq("owner_id", ownerId).in("status", ["pending", "overdue"])
        .lte("reference_month", today.slice(0, 7) + "-01").order("due_date");
      if (active && request === revision && !error) setCharges(subscriptionReminders(data || [], today));
    }
    const load = () => { refresh().catch(() => {}); };
    load();
    addEventListener("finance-data-changed", load);
    addEventListener("focus", load);
    const timer = setInterval(load, 15 * 60 * 1000);
    return () => {
      active = false;
      clearInterval(timer);
      removeEventListener("finance-data-changed", load);
      removeEventListener("focus", load);
    };
  }, [ownerId]);

  if (!charges.length) return null;
  const total = charges.reduce((sum, charge) => sum + Number(charge.amount), 0);
  return <section className="subscription-reminder" aria-label="Pendências de assinaturas">
    <div className="subscription-reminder-head">
      <Bell aria-hidden="true" />
      <div><strong>Assinaturas com pagamento pendente</strong><span>{charges.length} em aberto · {money(total)}</span></div>
      <button type="button" onClick={onOpen}>Abrir Assinaturas</button>
    </div>
    <ul>
      {charges.slice(0, 4).map(charge => <li key={charge.id}>
        {charge.participant_name} · {charge.subscriptions?.name || "Assinatura"} <strong>{money(Number(charge.amount))}</strong>
      </li>)}
    </ul>
  </section>;
}
