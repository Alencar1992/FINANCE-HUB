import { useEffect, useState } from "react";
import { Pencil, Plus, Search, Target, Trash2 } from "lucide-react";
import { supabase } from "./lib/supabase";
import { money, parseBRNumber, roundMoney } from "./lib/finance";
import { DebtPersonField, ManageDebtPeople, useDebtPeople } from "./features/debts/DebtPeople";
import { collectDebts } from "./features/debts/debt-service";

const labelDate = value => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR") : "Sem vencimento";
const rowBalance = row => roundMoney((row.total_installments - row.current_installment + 1) * Number(row.installment_amount));
const moneyInputPattern = /^(?:\d+(?:[,.]\d{1,2})?|\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?)$/;

export default function ExpenseElimination({ owner, notify, ask }) {
  const [items, setItems] = useState([]);
  const [loadState, setLoadState] = useState("loading");
  const [saving, setSaving] = useState(false);
  const [edit, setEdit] = useState(null);
  const [collection, setCollection] = useState(null);
  const [collecting, setCollecting] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const { people, defaultId, status } = useDebtPeople();
  const selected = people.find(row => row.id === (selectedId ?? defaultId));
  const total = roundMoney(items.filter(row => row.status === "active").reduce((sum, row) => sum + rowBalance(row), 0));
  const manualItems = selected ? items.filter(row => row.status === "active" && row.responsible_id === selected.id) : [];
  const manualTotal = roundMoney(manualItems.reduce((sum, row) => sum + rowBalance(row), 0));

  async function load() {
    const { data, error } = await supabase.from("expense_plan_items").select("*").eq("owner_id", owner.id).neq("status", "deleted").order("created_at", { ascending: false });
    if (error) { setLoadState("error"); return; }
    setItems(data ?? []);
    setLoadState("ready");
  }
  useEffect(() => { load(); }, [owner.id]);

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const responsibleId = form.get("responsible_id");
    if (!people.some(row => row.id === responsibleId && (row.active || row.id === edit.responsible_id))) return notify("Selecione uma pessoa ou adicione um novo nome à lista.");
    const amountText = String(form.get("amount") ?? "").trim();
    const amount = moneyInputPattern.test(amountText) ? parseBRNumber(amountText.includes(",") || !/^\d{1,3}(?:\.\d{3})+$/.test(amountText) ? amountText : amountText.replaceAll(".", "")) : NaN;
    const current = Number(form.get("current"));
    const count = Number(form.get("count"));
    const name = String(form.get("description")).trim();
    if (!name || !Number.isFinite(amount) || roundMoney(amount) <= 0 || amount >= 1e12 || !Number.isInteger(current) || !Number.isInteger(count) || current < 1 || count < current || count > 120) return notify("Confira a descrição, o valor e a quantidade de parcelas.");
    setSaving(true);
    try {
      const row = { owner_id: owner.id, name, creditor: String(form.get("creditor")).trim() || "Não informado", expense_date: form.get("date"), responsible_id: responsibleId, installment_amount: roundMoney(amount), current_installment: current, total_installments: count, updated_at: new Date().toISOString() };
      const query = supabase.from("expense_plan_items");
      const { error } = edit.id ? await query.update(row).eq("owner_id", owner.id).eq("id", edit.id).select("id").single() : await query.insert(row);
      if (error) return notify("Não foi possível salvar o gasto.");
      setEdit(null);
      await load();
      notify("Gasto salvo no plano. Nenhum lançamento foi criado no caixa.");
    } finally { setSaving(false); }
  }

  async function archive(row) {
    if (!await ask({ title: "Tirar gasto do plano?", message: "O gasto não será mais exibido no plano. Nenhuma dívida ou movimentação será alterada.", confirmLabel: "Tirar do plano", tone: "danger" })) return;
    const { error } = await supabase.from("expense_plan_items").update({ status: "deleted" }).eq("owner_id", owner.id).eq("id", row.id).select("id").single();
    if (error) return notify("Não foi possível tirar o gasto do plano.");
    await load();
  }

  async function collect(event) {
    event.preventDefault();
    if (!selected || collecting) return;
    setCollection(null); setSearchError(""); setCollecting(true);
    try { setCollection({ ...await collectDebts(owner.id, selected), person: selected.name }); }
    catch { setSearchError("Não foi possível consultar todas as origens. Tente novamente."); }
    finally { setCollecting(false); }
  }

  return <div className="elimination-page">
    <section className="elimination-hero"><div><small>CONTROLE DE DÍVIDAS</small><h2>Eliminar despesas</h2><p>Registre gastos do plano ou consulte as dívidas já lançadas em outros módulos.</p></div><div><span>Saldo dos gastos do plano</span><strong>{money(total)}</strong></div></section>
    <section className="expense-list debt-workspace" aria-label="Dívidas em aberto">
      <div className="panel-title"><div><h3>Dívidas em aberto por responsável</h3><p>Compras de cartão e dívidas diretas. A consulta não cria lançamentos e não dá baixa.</p></div></div>
      {status === "ready" && !people.length && <p>Cadastre a primeira pessoa em “Gerenciar pessoas”. Ela passa a ser a seleção padrão.</p>}
      <form className="debt-collect-form" onSubmit={collect}>
        <label>Pessoa<select value={selected?.id ?? ""} disabled={collecting} onChange={event => { setSelectedId(event.target.value); setCollection(null); setSearchError(""); }}><option value="">Selecione uma pessoa</option>{people.map(row => <option key={row.id} value={row.id}>{row.name}{row.active ? "" : " (arquivado)"}</option>)}</select></label>
        <button className="primary" disabled={!selected || collecting || status !== "ready"}><Search />{collecting ? "Consultando…" : "Coletar dívidas"}</button>
      </form>
      {searchError && <p role="alert">{searchError}</p>}
      {collection && <div aria-live="polite" className="debt-results"><strong>{collection.person}: {money(collection.total)} em aberto</strong>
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
      {items.map(row => <article key={row.id}><em><Target /></em><div><strong>{row.name}</strong><small>{people.find(person => person.id === row.responsible_id)?.name || "Responsável não informado"} · {row.creditor} · {row.expense_date ? labelDate(row.expense_date) : "Sem data registrada"}</small></div><b>{money(rowBalance(row))}</b><span>{row.status === "paid" ? "Pago" : `Parcela ${row.current_installment}/${row.total_installments}`}</span><button onClick={() => setEdit(row)} aria-label={`Editar ${row.name}`}><Pencil /></button><button className="danger" onClick={() => archive(row)} aria-label={`Tirar ${row.name} do plano`}><Trash2 /></button></article>)}
    </section>
    {edit && <section className="expense-list debt-workspace" aria-label={edit.id ? "Editar gasto" : "Novo gasto"}>
      <h3>{edit.id ? "Editar gasto" : "Novo gasto"}</h3>
      <form className="inline-form" key={edit.id || "new"} onSubmit={save}>
        <label>Descrição<input name="description" defaultValue={edit.name} maxLength={160} required /></label>
        <label>Credor ou cartão<input name="creditor" defaultValue={edit.creditor} maxLength={120} /></label>
        <DebtPersonField initialId={edit.id ? edit.responsible_id : undefined} />
        <label>Data do gasto<input name="date" type="date" defaultValue={edit.expense_date || new Date(edit.created_at || Date.now()).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })} required /></label>
        <label>Valor da parcela (R$)<input name="amount" inputMode="decimal" defaultValue={edit.installment_amount ? String(edit.installment_amount).replace(".", ",") : ""} required /></label>
        <label>Parcela atual<input name="current" type="number" min="1" max="120" defaultValue={edit.current_installment || 1} required /></label>
        <label>Quantidade de parcelas<input name="count" type="number" min="1" max="120" defaultValue={edit.total_installments || 1} required /></label>
        <div className="form-actions"><button type="button" disabled={saving} onClick={() => setEdit(null)}>Cancelar</button><button className="primary" disabled={saving || status !== "ready"}>{saving ? "Salvando…" : "Salvar gasto"}</button></div>
      </form>
    </section>}
  </div>;
}
