import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Search, Target, Trash2 } from "lucide-react";
import { supabase } from "./lib/supabase";
import { money, parseBRNumber, roundMoney } from "./lib/finance";
import { ManageDebtPeople, useDebtPeople } from "./features/debts/DebtPeople";
import { collectDebts, fetchExpensePlanHolder, setExpensePlanHolder } from "./features/debts/debt-service";

const labelDate = value => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR") : "Sem vencimento";
const rowBalance = row => roundMoney((row.total_installments - row.current_installment + 1) * Number(row.installment_amount));
const moneyInputPattern = /^(?:\d+(?:[,.]\d{1,2})?|\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?)$/;

export default function ExpenseElimination({ owner, notify, ask }) {
  const [config, setConfig] = useState({ status: "loading", id: null });
  const [chosen, setChosen] = useState("");
  const [saving, setSaving] = useState(false);
  const { people, status } = useDebtPeople();
  const holder = people.find(person => person.id === config.id);
  const load = useCallback(async () => {
    const { data, error } = await fetchExpensePlanHolder(owner.id);
    setConfig(error ? { status:"error", id:null } : { status:"ready", id:data?.holder_id ?? null });
  }, [owner.id]);
  useEffect(() => { load(); }, [load]);

  async function configure(event) {
    event.preventDefault();
    const person = people.find(person => person.id === chosen && person.active);
    if (saving || config.id || !person) return;
    setSaving(true);
    try {
      const confirmed = await ask({ kind:"confirm", title:"Confirmar titular do plano?", message:`O plano ficará restrito a ${person.name}. A tela não permite trocar o titular depois de confirmar.`, confirmLabel:"Confirmar titular" });
      if (!confirmed) return;
      const { error } = await setExpensePlanHolder(chosen);
      if (error) notify("Não foi possível definir o titular. Confira se o plano já foi configurado em outro dispositivo.");
      await load();
    } finally { setSaving(false); }
  }

  if (config.status === "loading" || status === "loading") return <p role="status">Carregando o plano pessoal…</p>;
  if (config.status === "error") return <p role="alert">Não foi possível carregar o titular do plano. <button onClick={load}>Tentar novamente</button></p>;
  if (status === "error" || (config.id && !holder)) return <section className="expense-list debt-workspace"><p role="alert">Não foi possível identificar o titular do plano. Nenhuma dívida foi exibida.</p><ManageDebtPeople /></section>;
  if (!holder) return <section className="expense-list debt-workspace">
    <h2>Definir o titular do plano</h2>
    <p>Escolha a pessoa dona deste plano. É uma configuração inicial, independente do padrão de novos lançamentos.</p>
    {people.some(person => person.active) ? <form className="debt-collect-form" onSubmit={configure}>
      <label>Titular inicial do plano<select value={chosen} onChange={event => setChosen(event.target.value)} disabled={saving} required>
        <option value="">Selecione o titular</option>{people.filter(person => person.active).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select></label><button className="primary" disabled={!chosen || saving}>{saving ? "Salvando…" : "Definir titular"}</button>
    </form> : <p>Adicione o titular em “Gerenciar pessoas” antes de configurar.</p>}
    <ManageDebtPeople />
  </section>;
  return <ExpensePlan key={`${owner.id}:${holder.id}`} owner={owner} holder={holder} notify={notify} ask={ask} />;
}

function ExpensePlan({ owner, holder, notify, ask }) {
  const [items, setItems] = useState([]);
  const [loadState, setLoadState] = useState("loading");
  const [saving, setSaving] = useState(false);
  const [edit, setEdit] = useState(null);
  const [collection, setCollection] = useState(null);
  const [collecting, setCollecting] = useState(false);
  const [searchError, setSearchError] = useState("");
  const manualItems = items.filter(row => row.status === "active");
  const manualTotal = roundMoney(manualItems.reduce((sum, row) => sum + rowBalance(row), 0));

  async function load() {
    const { data, error } = await supabase.from("expense_plan_items").select("*").eq("owner_id", owner.id).eq("responsible_id", holder.id).neq("status", "deleted").order("created_at", { ascending: false });
    if (error) { setLoadState("error"); return; }
    setItems((data ?? []).filter(row => row.responsible_id === holder.id));
    setLoadState("ready");
  }
  useEffect(() => { load(); }, [owner.id, holder.id]);

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const amountText = String(form.get("amount") ?? "").trim();
    const amount = moneyInputPattern.test(amountText) ? parseBRNumber(amountText.includes(",") || !/^\d{1,3}(?:\.\d{3})+$/.test(amountText) ? amountText : amountText.replaceAll(".", "")) : NaN;
    const current = Number(form.get("current"));
    const count = Number(form.get("count"));
    const name = String(form.get("description")).trim();
    if (!name || !Number.isFinite(amount) || roundMoney(amount) <= 0 || amount >= 1e12 || !Number.isInteger(current) || !Number.isInteger(count) || current < 1 || count < current || count > 120) return notify("Confira a descrição, o valor e a quantidade de parcelas.");
    setSaving(true);
    try {
      const row = { owner_id: owner.id, name, creditor: String(form.get("creditor")).trim() || "Não informado", expense_date: form.get("date"), responsible_id: holder.id, installment_amount: roundMoney(amount), current_installment: current, total_installments: count, updated_at: new Date().toISOString() };
      const query = supabase.from("expense_plan_items");
      const { error } = edit.id ? await query.update(row).eq("owner_id", owner.id).eq("responsible_id", holder.id).eq("id", edit.id).select("id").single() : await query.insert(row);
      if (error) return notify("Não foi possível salvar o gasto.");
      setEdit(null);
      await load();
      notify("Gasto salvo no plano. Nenhum lançamento foi criado no caixa.");
    } finally { setSaving(false); }
  }

  async function archive(row) {
    if (!await ask({ title: "Tirar gasto do plano?", message: "O gasto não será mais exibido no plano. Nenhuma dívida ou movimentação será alterada.", confirmLabel: "Tirar do plano", tone: "danger" })) return;
    const { error } = await supabase.from("expense_plan_items").update({ status: "deleted" }).eq("owner_id", owner.id).eq("responsible_id", holder.id).eq("id", row.id).select("id").single();
    if (error) return notify("Não foi possível tirar o gasto do plano.");
    await load();
  }

  async function collect(event) {
    event.preventDefault();
    if (collecting) return;
    setCollection(null); setSearchError(""); setCollecting(true);
    try { setCollection(await collectDebts(owner.id, holder)); }
    catch { setSearchError("Não foi possível consultar todas as origens. Tente novamente."); }
    finally { setCollecting(false); }
  }

  return <div className="elimination-page">
    <section className="elimination-hero"><div><small>PLANO PESSOAL</small><h2>Eliminar despesas</h2><p>Titular: {holder.name}</p></div>{loadState === "ready" && <div><span>Saldo dos gastos do plano</span><strong>{money(manualTotal)}</strong></div>}</section>
    <section className="expense-list debt-workspace" aria-label="Dívidas em aberto">
      <div className="panel-title"><div><h3>Dívidas em aberto por responsável</h3><p>Compras de cartão e dívidas diretas. A consulta não cria lançamentos e não dá baixa.</p></div></div>
      <form className="debt-collect-form" onSubmit={collect}>
        <button className="primary" disabled={collecting}><Search />{collecting ? "Consultando…" : "Coletar dívidas"}</button>
      </form>
      {searchError && <p role="alert">{searchError}</p>}
      {collection && <div aria-live="polite" className="debt-results"><strong>{holder.name}: {money(collection.total)} em aberto</strong>
        {!collection.items.length && <p>Nenhuma dívida em aberto encontrada.</p>}
        <ul>{collection.items.map(row => <li key={row.key}><div><b>{row.label}</b><small>{row.source} · {labelDate(row.due)}{row.installment ? ` · Parcela ${row.installment}` : ""}</small></div><strong>{money(row.amount)}</strong></li>)}</ul>
        {manualItems.length > 0 && <><strong>{money(manualTotal)} em gastos manuais da pessoa (fora do total coletado)</strong><ul>{manualItems.map(row => <li key={row.id}><b>{row.name}</b><strong>{money(rowBalance(row))}</strong></li>)}</ul></>}
      </div>}
      <ManageDebtPeople />
    </section>
    <section className="expense-list"><div className="panel-title"><div><h3>Gastos do plano</h3><p>Registros manuais, separados do caixa e do total coletado.</p></div><button className="primary" onClick={() => setEdit({})}><Plus />Registrar gasto</button></div>
      {loadState === "loading" && <p>Carregando gastos…</p>}
      {loadState === "error" && <p role="alert">Não foi possível carregar os gastos. <button onClick={load}>Tentar novamente</button></p>}
      {loadState === "ready" && !items.length && <p>Nenhum gasto registrado no plano.</p>}
      {items.map(row => <article key={row.id}><em><Target /></em><div><strong>{row.name}</strong><small>{row.creditor} · {row.expense_date ? labelDate(row.expense_date) : "Sem data registrada"}</small></div><b>{money(rowBalance(row))}</b><span>{row.status === "paid" ? "Pago" : `Parcela ${row.current_installment}/${row.total_installments}`}</span><button onClick={() => setEdit(row)} aria-label={`Editar ${row.name}`}><Pencil /></button><button className="danger" onClick={() => archive(row)} aria-label={`Tirar ${row.name} do plano`}><Trash2 /></button></article>)}
    </section>
    {edit && <section className="expense-list debt-workspace" aria-label={edit.id ? "Editar gasto" : "Novo gasto"}>
      <h3>{edit.id ? "Editar gasto" : "Novo gasto"}</h3>
      <form className="inline-form" key={edit.id || "new"} onSubmit={save}>
        <label>Descrição<input name="description" defaultValue={edit.name} maxLength={160} required /></label>
        <label>Credor ou cartão<input name="creditor" defaultValue={edit.creditor} maxLength={120} /></label>
        <label>Data do gasto<input name="date" type="date" defaultValue={edit.expense_date || new Date(edit.created_at || Date.now()).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })} required /></label>
        <label>Valor da parcela (R$)<input name="amount" inputMode="decimal" defaultValue={edit.installment_amount ? String(edit.installment_amount).replace(".", ",") : ""} required /></label>
        <label>Parcela atual<input name="current" type="number" min="1" max="120" defaultValue={edit.current_installment || 1} required /></label>
        <label>Quantidade de parcelas<input name="count" type="number" min="1" max="120" defaultValue={edit.total_installments || 1} required /></label>
        <div className="form-actions"><button type="button" disabled={saving} onClick={() => setEdit(null)}>Cancelar</button><button className="primary" disabled={saving}>{saving ? "Salvando…" : "Salvar gasto"}</button></div>
      </form>
    </section>}
  </div>;
}
