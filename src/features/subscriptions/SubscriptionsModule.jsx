import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Check, Plus, Send, X } from "lucide-react";
import { SubscriptionLogo } from "./SubscriptionLogo";
import { MoneyInput } from "../../components/MoneyInput";
import { formatBRLInput, money, parseBRNumber } from "../../lib/finance";
import { supabase } from "../../lib/supabase";
import { financeDate, isOpenCharge, readSubscriptionShares, subscriptionWhatsApp, whatsappNumber } from "./subscription-rules";

const newParticipant = () => ({ key: crypto.randomUUID(), name: "", phone: "", amount: "" });
const monthLabel = month => new Date(month + "T12:00:00").toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

function chargeFor(subscription, person, ownerId, month, today, amount = person.amount) {
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const due = month.slice(0, 8) + String(Math.min(subscription.due_day || 31, lastDay)).padStart(2, "0");
  return {
    owner_id: ownerId, subscription_id: subscription.id,
    participant_name: person.name, phone: person.phone || null, amount,
    reference_month: month, due_date: due, status: due < today ? "overdue" : "pending",
  };
}

export function SubscriptionsModule({ ownerId, notify, renderStreamingAccess }) {
  const [subscriptions, setSubscriptions] = useState([]);
  const [charges, setCharges] = useState([]);
  const [editor, setEditor] = useState(null);
  const [shared, setShared] = useState(false);
  const [participants, setParticipants] = useState([]);
  const [retroId, setRetroId] = useState("");
  const [period, setPeriod] = useState("open-current");
  const [loadingError, setLoadingError] = useState(false);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const latestRead = useRef(0);
  const today = financeDate();
  const reference = today.slice(0, 7) + "-01";
  const retroSubscription = subscriptions.find(item => item.id === retroId);

  const load = useCallback(async () => {
    const request = ++latestRead.current;
    const [list, payments] = await Promise.all([
      supabase.from("subscriptions").select("*,cards(name)").eq("owner_id", ownerId).order("created_at", { ascending: false }),
      supabase.from("subscription_charges").select("*,subscriptions!subscription_charge_owner(name)").eq("owner_id", ownerId).order("reference_month", { ascending: false }),
    ]);
    if (request !== latestRead.current) return;
    setLoadingError(Boolean(list.error || payments.error));
    if (list.error || payments.error) return;
    setSubscriptions(list.data || []);
    setCharges(payments.data || []);
  }, [ownerId]);

  useEffect(() => {
    const refresh = () => { load().catch(() => setLoadingError(true)); };
    refresh();
    addEventListener("finance-data-changed", refresh);
    return () => {
      latestRead.current++;
      removeEventListener("finance-data-changed", refresh);
    };
  }, [load]);

  async function mutate(operation) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    try { await operation(); }
    catch { notify("Não foi possível concluir a operação. Confira os dados e tente novamente."); }
    finally { writing.current = false; setBusy(false); }
  }

  function startEdit(subscription) {
    setRetroId("");
    setEditor(subscription || {});
    setShared(Boolean(subscription?.is_shared));
    setParticipants(subscription?.participants?.length
      ? subscription.participants.map(person => ({ ...newParticipant(), ...person, amount: formatBRLInput(person.amount) }))
      : [newParticipant()]);
  }

  function updatePerson(key, field, value) {
    setParticipants(rows => rows.map(row => row.key === key ? { ...row, [field]: value } : row));
  }

  function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    return mutate(async () => {
      const amount = parseBRNumber(form.get("amount"));
      const people = shared ? readSubscriptionShares(form, amount) : [];
      const name = String(form.get("name") || "").trim();
      if (!name || !(amount > 0) || !people) return notify("Confira o nome, o valor da assinatura e as partes de cada pessoa.");
      const payload = { name, amount, due_day: Number(form.get("due_day")),
        is_shared: shared, participants: people, updated_at: new Date().toISOString() };
      const table = supabase.from("subscriptions");
      const { data, error } = await (editor.id
        ? table.update(payload).eq("id", editor.id).eq("owner_id", ownerId)
        : table.insert({ ...payload, owner_id: ownerId }))
        .select("id,due_day").single();
      if (error) return notify("Não foi possível salvar a assinatura.");
      let chargeError = null;
      if (!editor.id && people.length) {
        const result = await supabase.from("subscription_charges").upsert(
          people.map(person => chargeFor(data, person, ownerId, reference, today)),
          { onConflict: "subscription_id,participant_name,reference_month", ignoreDuplicates: true },
        );
        chargeError = result.error;
      }
      setEditor(null);
      dispatchEvent(new Event("finance-data-changed"));
      notify(chargeError ? "Assinatura salva. A geração das cobranças será retomada pela rotina diária." : "Assinatura salva.");
    });
  }

  function openRetroactive() {
    const available = subscriptions.find(item => item.is_shared && item.participants?.length);
    if (!available) return notify("Cadastre uma assinatura dividida antes de lançar cobranças retroativas.");
    setEditor(null);
    setRetroId(available.id);
  }

  function saveRetroactive(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    return mutate(async () => {
      const person = retroSubscription?.participants?.find(row => row.name === form.get("person"));
      const month = String(form.get("month"));
      const entered = String(form.get("amount") || "").trim();
      const amount = entered ? parseBRNumber(entered) : Number(person?.amount);
      if (!person || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > reference.slice(0, 7) || !(amount > 0)) {
        return notify("Confira a pessoa, o mês inicial e o valor.");
      }
      const first = new Date(month + "-01T12:00:00Z");
      const end = form.get("through_current") ? reference : month + "-01";
      const months = [];
      while (first.toISOString().slice(0, 10) <= end && months.length < 60) {
        months.push(first.toISOString().slice(0, 10));
        first.setUTCMonth(first.getUTCMonth() + 1);
      }
      if (first.toISOString().slice(0, 10) <= end) return notify("Informe um intervalo de até 60 meses.");
      const { error } = await supabase.from("subscription_charges").upsert(
        months.map(item => chargeFor(retroSubscription, person, ownerId, item, today, amount)),
        { onConflict: "subscription_id,participant_name,reference_month", ignoreDuplicates: true },
      );
      if (error) return notify("Não foi possível salvar as cobranças retroativas.");
      setRetroId("");
      dispatchEvent(new Event("finance-data-changed"));
      notify("Cobranças retroativas conferidas e registradas.");
    });
  }

  function pay(charge) {
    return mutate(async () => {
      const now = new Date().toISOString();
      const { data, error } = await supabase.from("subscription_charges")
        .update({ status: "paid", paid_at: now, updated_at: now }).eq("id", charge.id)
        .eq("owner_id", ownerId).in("status", ["pending", "overdue"]).select("id").maybeSingle();
      if (error) return notify("Não foi possível registrar o pagamento.");
      dispatchEvent(new Event("finance-data-changed"));
      notify(data ? "Pagamento registrado." : "A cobrança já foi atualizada. Confira o histórico.");
    });
  }

  function toggleSubscription(subscription) {
    return mutate(async () => {
      const { data, error } = await supabase.from("subscriptions")
        .update({ active: !subscription.active, updated_at: new Date().toISOString() })
        .eq("owner_id", ownerId).eq("id", subscription.id).eq("active", subscription.active).select("id").maybeSingle();
      if (error || !data) return notify("Não foi possível alterar o status da assinatura.");
      dispatchEvent(new Event("finance-data-changed"));
      notify(subscription.active ? "Assinatura pausada para os próximos lançamentos." : "Assinatura reativada.");
    });
  }

  const displayCharges = charges.filter(charge => period === "all" ||
    (period === "open-current" ? isOpenCharge(charge) || charge.reference_month === reference : charge.reference_month === period));
  const grouped = new Map();
  for (const charge of displayCharges) {
    const key = JSON.stringify([charge.participant_name.trim().toLocaleLowerCase("pt-BR"), whatsappNumber(charge.phone)]);
    if (!grouped.has(key)) grouped.set(key, { name: charge.participant_name, rows: [] });
    grouped.get(key).rows.push(charge);
  }
  const months = [...new Set([reference, ...charges.map(charge => charge.reference_month)])].sort().reverse();

  return <div className="streaming-page">
    <div className="page-head">
      <div><h2>Assinaturas</h2><p>Gerencie suas assinaturas mensais e acompanhe os pagamentos de cada pessoa.</p></div>
      <div className="page-actions">
        <button type="button" onClick={openRetroactive} disabled={busy}><CalendarDays />Cobrança retroativa</button>
        <button type="button" className="primary" onClick={() => startEdit(null)} disabled={busy}><Plus />Nova assinatura avulsa</button>
      </div>
    </div>
    {loadingError && <p role="alert">Não foi possível carregar as assinaturas. <button type="button" onClick={() => load()}>Tentar novamente</button></p>}
    {editor && <form className="inline-form streaming-form" onSubmit={save}>
      <div className="modal-head wide">
        <div><h2>{editor.id ? "Editar assinatura" : "Nova assinatura avulsa"}</h2>
          <p>{editor.id ? "As alterações se aplicam às próximas cobranças geradas." : "Para vincular ao cartão, use Compra no cartão de crédito em Movimentações."}</p></div>
        <button type="button" aria-label="Fechar edição de assinatura" onClick={() => setEditor(null)} disabled={busy}><X /></button>
      </div>
      <label>Nome<input name="name" maxLength={160} defaultValue={editor.name} required /></label>
      <label>Valor mensal<MoneyInput name="amount" defaultValue={editor.amount} required /></label>
      <label>Dia limite para pagar a parte<input name="due_day" type="number" min="1" max="31" defaultValue={editor.due_day || 31} required /></label>
      <label className="setting-row share-toggle"><span>Assinatura dividida</span>
        <input type="checkbox" checked={shared} onChange={event => setShared(event.target.checked)} />
      </label>
      {shared && <div className="participants wide">
        <button type="button" disabled={participants.length >= 30} onClick={() => setParticipants(rows => [...rows, newParticipant()])}><Plus />Adicionar pessoa</button>
        {participants.map((person, index) => <div key={person.key} className="participant-row">
          <label>Nome<input name="participant_name" maxLength={100} value={person.name} onChange={event => updatePerson(person.key, "name", event.target.value)} required /></label>
          <label>WhatsApp<input name="participant_phone" type="tel" value={person.phone || ""} onChange={event => updatePerson(person.key, "phone", event.target.value)} required /></label>
          <label>Valor da parte<MoneyInput name="participant_amount" value={person.amount} onValueChange={value => updatePerson(person.key, "amount", value)} required /></label>
          {participants.length > 1 && <button type="button" aria-label={`Remover pessoa ${index + 1}`} onClick={() => setParticipants(rows => rows.filter(row => row.key !== person.key))}><X /></button>}
        </div>)}
      </div>}
      <div className="form-actions wide"><button type="button" onClick={() => setEditor(null)} disabled={busy}>Cancelar</button><button className="primary" disabled={busy}>Salvar assinatura</button></div>
    </form>}
    {retroSubscription && <form className="inline-form retroactive-charge-form" onSubmit={saveRetroactive}>
      <h2 className="wide">Adicionar cobrança retroativa</h2>
      <label>Assinatura<select value={retroId} onChange={event => setRetroId(event.target.value)} required>
        {subscriptions.filter(item => item.is_shared && item.participants?.length).map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select></label>
      <label>Pessoa<select key={retroId} name="person" required><option value="">Selecione</option>
        {retroSubscription.participants.map(person => <option key={person.name} value={person.name}>{person.name}</option>)}
      </select></label>
      <label>Mês inicial<input type="month" name="month" defaultValue={reference.slice(0, 7)} max={reference.slice(0, 7)} required /></label>
      <label>Valor mensal opcional<MoneyInput name="amount" placeholder="Usar valor cadastrado" /></label>
      <label className="setting-row wide"><span>Gerar até o mês atual</span><input name="through_current" type="checkbox" defaultChecked /></label>
      <div className="form-actions wide"><button type="button" onClick={() => setRetroId("")} disabled={busy}>Cancelar</button><button className="primary" disabled={busy}>Adicionar cobranças</button></div>
    </form>}
    <div className="streaming-subscriptions">
      {subscriptions.map(subscription => <article key={subscription.id}>
        <SubscriptionLogo name={subscription.name} />
        <div><h3>{subscription.name}</h3>
          <p>{subscription.cards?.name ? `Cartão ${subscription.cards.name} · ` : ""}{subscription.is_shared ? `Dividida com ${subscription.participants?.length || 0} · ` : ""}{subscription.active ? "Ativa" : "Pausada"}</p>
          {subscription.category && <small>{subscription.category}</small>}
        </div>
        <strong>{money(Number(subscription.amount))}/mês</strong>
        <div className="subscription-actions">
          <button type="button" onClick={() => startEdit(subscription)} disabled={busy} aria-label={`Editar ${subscription.name}`}>Editar</button>
          <button type="button" onClick={() => toggleSubscription(subscription)} disabled={busy}>{subscription.active ? "Pausar" : "Reativar"}</button>
        </div>
      </article>)}
      {!subscriptions.length && !loadingError && <p>Nenhuma assinatura cadastrada.</p>}
    </div>
    <div className="streaming-people">
      <div className="page-head"><h2>Cobranças por pessoa</h2>
        <label>Período <select className="subscription-period" value={period} onChange={event => setPeriod(event.target.value)}>
          <option value="open-current">Mês atual e pendências anteriores</option><option value="all">Todos os meses</option>
          {months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}
        </select></label>
      </div>
      {[...grouped.entries()].map(([key, person]) => {
        const pending = person.rows.filter(isOpenCharge);
        const total = pending.reduce((sum, charge) => sum + Number(charge.amount), 0);
        const link = subscriptionWhatsApp(pending);
        return <article key={key}>
          <div className="stream-person-head"><span>{person.name[0]}</span>
            <div><h3>{person.name}</h3><small>{pending.length} em aberto</small></div><strong>{money(total)}</strong></div>
          <div className="stream-charge-list">
            {person.rows.map(charge => <div key={charge.id}>
              <span><b>{charge.subscriptions?.name || "Assinatura"}</b><small>{monthLabel(charge.reference_month)}</small></span>
              <strong>{money(Number(charge.amount))}</strong>
              <i className={charge.status}>{({ pending: "Pendente", paid: "Pago", overdue: "Vencido", cancelled: "Cancelado" })[charge.status]}</i>
              {isOpenCharge(charge) && <button type="button" disabled={busy} onClick={() => pay(charge)}><Check />Marcar como pago</button>}
            </div>)}
          </div>
          {pending.length > 0 && <button type="button" className="whatsapp" onClick={() => link
            ? window.open(link, "_blank", "noopener,noreferrer") : notify("Confira o WhatsApp dessa pessoa na cobrança.")}><Send />Cobrar pelo WhatsApp</button>}
        </article>;
      })}
      {!grouped.size && !loadingError && <p>Nenhuma cobrança no período selecionado.</p>}
    </div>
    <div className="streaming-history">
      <h2>Histórico mensal</h2>
      <section>{months.slice(0, 4).map(month => {
        const rows = charges.filter(charge => charge.reference_month === month);
        const paid = rows.filter(charge => charge.status === "paid").reduce((sum, charge) => sum + Number(charge.amount), 0);
        const open = rows.filter(isOpenCharge).reduce((sum, charge) => sum + Number(charge.amount), 0);
        return <article key={month}><small>{monthLabel(month)}</small><strong>{money(paid + open)}</strong>
          <span>Pago {money(paid)}</span><span>Em aberto {money(open)}</span></article>;
      })}</section>
    </div>
    {renderStreamingAccess?.(subscriptions)}
  </div>;
}
