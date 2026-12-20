import { useEffect, useRef, useState } from "react";
import { MoneyInput } from "../../components/MoneyInput";
import { formatBRLInput, money, parseBRNumber } from "../../lib/finance";
import { deliveryPeriod, localDeliveryDate, validDeliveryDate } from "../deliveries/delivery-diary";
import { addReserveContribution, fetchPayoffData, fetchReserve } from "./reserve-service";
import { planPayoff, reserveTotals } from "./reserve-rules";
import "./reserve.css";

const sourceLabels = {
  salary: "Reserva de Poupança · Salário", advance: "Reserva de Poupança · Adiantamento",
  cash: "Avulso · Saiu do meu saldo", external: "Avulso · Valor já guardado fora do app",
};
const displayDay = iso => iso.slice(0, 10).split("-").reverse().join("/");

export function ReserveModule({ ownerId, title, notify, children, onOpenDebtPlan }) {
  const [snapshot, setSnapshot] = useState(null);
  const [revision, setRevision] = useState(0);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const request = useRef(null);
  const inFlight = useRef(false);
  const refresh = () => setRevision(current => current + 1);
  useEffect(() => {
    let active = true;
    fetchReserve(ownerId).then(
      data => { if (active) setSnapshot({ ownerId, revision, data }); },
      () => { if (active) setSnapshot({ ownerId, revision, error: true }); },
    );
    return () => { active = false; };
  }, [ownerId, revision]);
  useEffect(() => {
    const update = () => setRevision(current => current + 1);
    window.addEventListener("finance-data-changed", update);
    return () => window.removeEventListener("finance-data-changed", update);
  }, []);
  const current = snapshot?.ownerId === ownerId && snapshot.revision === revision ? snapshot : null;
  const totals = current?.data ? reserveTotals(current.data.investments, current.data.contributions, current.data.withdrawals) : null;
  const amount = parseBRNumber(form?.amount);

  async function add(event) {
    event.preventDefault();
    if (inFlight.current || !form.source || !Number.isFinite(amount) || amount <= 0 || amount >= 1e12) return;
    request.current ??= crypto.randomUUID();
    inFlight.current = true;
    setSaving(true);
    setSaveError("");
    try {
      await addReserveContribution(request.current, amount, form.source);
      request.current = null;
      setForm(null);
      window.dispatchEvent(new Event("finance-data-changed"));
      notify(`Aporte registrado na ${title}.`);
    } catch {
      setSaveError("Não foi possível confirmar o aporte. Tente novamente com os mesmos dados para evitar duplicidade.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return <div className="reserve-page">
    <div className="page-head"><div><h2>{title}</h2><p>Acompanhe o dinheiro separado para sua reserva.</p></div></div>
    <section className="panel reserve-panel" aria-label="Saldo da reserva">
      {!current ? <p role="status">Carregando reserva…</p> : current.error ? <p role="alert">
        Não foi possível carregar a reserva. <button type="button" onClick={refresh}>Tentar novamente</button>
      </p> : <>
        <div className="reserve-totals">
          <div><span>Total da {title}</span><strong>{money(totals.total)}</strong></div>
          <div><span>Posição da Reserva de Poupança</span><strong>{money(totals.salaryReserve)}</strong></div>
          <div><span>Aportes avulsos</span><strong>{money(totals.manual)}</strong></div>
          {current.data.withdrawals?.length > 0 && <div><span>Usos em desejos</span><strong>{money(current.data.withdrawals.reduce((sum, row) => sum + Number(row.purchase_amount), 0))}</strong></div>}
        </div>
        {!form && <button type="button" className="primary" onClick={() => setForm({ amount: "", source: "" })}>Adicionar aporte avulso</button>}
      </>}
      {form && <form className="form reserve-form" aria-label="Aporte avulso" onSubmit={add}>
        <fieldset disabled={saving || Boolean(saveError)}>
          <legend>Novo aporte</legend>
          <label>Valor do aporte<MoneyInput value={form.amount} onValueChange={value => setForm({ ...form, amount: value })} required /></label>
          <label>Origem do dinheiro<select value={form.source} onChange={e => setForm({ ...form, source: e.target.value })} required>
            <option value="">Escolha a origem</option>
            <option value="cash">Saiu do meu saldo</option>
            <option value="external">Valor já guardado fora do app</option>
          </select></label>
        </fieldset>
        {form.source && <p>{form.source === "cash" ? "O valor soma à reserva e registra uma única saída no saldo disponível." : "O valor soma à reserva, sem lançar entrada ou saída no saldo disponível."}</p>}
        {saveError && <p role="alert">{saveError}</p>}
        <div className="form-actions">
          {!saveError && <button type="button" disabled={saving} onClick={() => setForm(null)}>Cancelar</button>}
          <button className="primary" disabled={saving || !form.source || !(amount > 0) || amount >= 1e12}>
            {saving ? "Registrando…" : saveError ? "Tentar novamente" : "Registrar aporte"}
          </button>
        </div>
      </form>}
    </section>
    {current?.data && <section className="panel reserve-panel"><h3>Histórico de aportes</h3>
      {!current.data.history.length ? <p>Nenhum aporte encontrado.</p> : <ul className="reserve-list">
        {current.data.history.map(item => <li key={`${item.source}:${item.id}`}>
          <div><strong>{sourceLabels[item.source]}</strong><small>{displayDay(item.created_at)}</small></div>
          <strong>{money(item.amount)}</strong>
        </li>)}
      </ul>}
    </section>}
    <PayoffSimulation ownerId={ownerId} onOpenDebtPlan={onOpenDebtPlan} />
    {children}
  </div>;
}

function PayoffSimulation({ ownerId, onOpenDebtPlan }) {
  const [mode, setMode] = useState("month");
  const [anchor, setAnchor] = useState(localDeliveryDate);
  const [request, setRequest] = useState(null);
  const [limit, setLimit] = useState("");
  const sequence = useRef(0);

  async function simulate(event) {
    event.preventDefault();
    if (!validDeliveryDate(anchor) || request?.loading) return;
    const version = ++sequence.current;
    const period = deliveryPeriod(mode, anchor);
    setRequest({ loading: true });
    try {
      const data = await fetchPayoffData(ownerId, period);
      if (version !== sequence.current) return;
      setLimit(data?.summary.net > 0 ? formatBRLInput(data.summary.net) : "");
      setRequest({ data });
    } catch {
      if (version === sequence.current) setRequest({ error: true });
    }
  }
  function changePeriod(set, value) {
    sequence.current += 1;
    setRequest(null);
    set(value);
  }
  const data = request?.data;
  const plan = data ? planPayoff(data.debts, data.summary.net, parseBRNumber(limit) || 0) : null;
  return <section className="panel reserve-panel" aria-label="Plano de quitação com Entregas">
    <h3>Plano de quitação com Entregas</h3>
    <p>Simule o uso do ganho líquido depois do combustível. A sugestão começa pelas dívidas de menor saldo e não faz pagamentos nem usa a reserva.</p>
    <form className="form reserve-period" onSubmit={simulate}>
      <label>Período<select value={mode} onChange={e => changePeriod(setMode, e.target.value)}>
        <option value="month">Mês</option><option value="week">Semana</option>
      </select></label>
      <label>Data de referência<input type="date" value={anchor} max={localDeliveryDate()} onChange={e => changePeriod(setAnchor, e.target.value)} required /></label>
      <button className="primary" disabled={request?.loading || !validDeliveryDate(anchor)}>{request?.loading ? "Consultando…" : "Calcular plano"}</button>
    </form>
    {request?.error && <p role="alert">Não foi possível consultar todos os dados para a simulação. Tente novamente.</p>}
    {request?.data === null && <p>Defina o titular em <button type="button" onClick={onOpenDebtPlan}>Eliminar despesas</button> para usar o plano.</p>}
    {data && <>
      <p>Titular: <strong>{data.holder.name}</strong></p>
      {!data.summary.days ? <p>Nenhuma entrega no período.</p>
        : data.summary.net === null ? <p role="status">Complete os dados de combustível em Entregas para calcular o ganho líquido do período.</p>
          : <p>Ganho líquido estimado: <strong>{money(data.summary.net)}</strong></p>}
      {!data.debts.length && <p>Nenhuma dívida a pagar em aberto para o titular.</p>}
      {plan && data.summary.net > 0 && data.debts.length > 0 && <>
        <label>Valor a destinar<MoneyInput value={limit} onValueChange={setLimit} /></label>
        {parseBRNumber(limit) > data.summary.net && <p>A simulação foi limitada ao ganho líquido do período.</p>}
        <p role="status">A usar: <strong>{money(plan.used)}</strong> · Do valor destinado, sobra: <strong>{money(plan.leftover)}</strong></p>
        <ol className="reserve-list">{plan.items.map(debt => <li key={debt.key}>
          <div><strong>{debt.label}</strong><small>{debt.source} · Saldo atual: {money(debt.amount)}</small></div>
          <div><strong>Destinar {money(debt.allocated)}</strong><small>Saldo simulado: {money(debt.remaining)}</small></div>
        </li>)}</ol>
      </>}
    </>}
  </section>;
}
