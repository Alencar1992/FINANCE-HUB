import { useCallback, useEffect, useRef, useState } from "react";
import { MoneyInput } from "../../components/MoneyInput";
import { money, parseBRNumber } from "../../lib/finance";
import { supabase } from "../../lib/supabase";
import { readPages } from "../../lib/read-pages";
import "./delivery-account.css";

export function DeliveryAccountPanel({ card, notify }) {
  const [snapshot, setSnapshot] = useState(null);
  const [reservations, setReservations] = useState([]);
  const [additions, setAdditions] = useState([]);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [entry, setEntry] = useState(null);
  const request = useRef(0);
  const writing = useRef(false);

  const load = useCallback(async () => {
    const id = ++request.current;
    const [balance, history, reservedHistory] = await Promise.all([
      supabase.rpc("delivery_account_balance", { p_card_id: card.id }),
      supabase.from("delivery_account_additions").select("id,amount,description,created_at")
        .eq("owner_id", card.owner_id).eq("card_id", card.id).order("created_at", { ascending: false }).limit(8),
      readPages(() => supabase.from("wish_next_history").select("id,description,amount,action,created_at")
        .eq("owner_id", card.owner_id).eq("card_id", card.id).order("created_at", { ascending: false }))
        .then(data => ({ data }), error => ({ error })),
    ]);
    if (id !== request.current) return;
    setError(Boolean(balance.error || history.error || reservedHistory.error || !balance.data));
    if (balance.data && !balance.error) setSnapshot(balance.data);
    if (!reservedHistory.error) setReservations(reservedHistory.data);
    if (!history.error) setAdditions(history.data || []);
  }, [card.id, card.owner_id]);

  useEffect(() => {
    load();
    addEventListener("finance-data-changed", load);
    return () => { request.current++; removeEventListener("finance-data-changed", load); };
  }, [load]);

  async function addValue(event) {
    event.preventDefault();
    if (writing.current) return;
    const form = new FormData(event.currentTarget);
    const amount = parseBRNumber(form.get("amount"));
    if (!(amount > 0) || amount >= 1e12) return notify("Informe um valor avulso válido.");
    const description = String(form.get("description") || "").trim() || "Valor avulso";
    const row = { id: entry.id, owner_id: card.owner_id, card_id: card.id, amount, description };
    writing.current = true;
    setSaving(true);
    try {
      const table = supabase.from("delivery_account_additions");
      const { data, error: writeError } = await table.upsert(row, { onConflict: "id", ignoreDuplicates: true })
        .select("id").maybeSingle();
      if (writeError) throw writeError;
      if (!data) {
        const { data: saved, error: readError } = await supabase.from("delivery_account_additions")
          .select("amount,description").eq("owner_id", card.owner_id).eq("card_id", card.id).eq("id", entry.id).maybeSingle();
        if (readError || Number(saved?.amount) !== amount || saved?.description !== description) {
          throw new Error("Valor não confirmado.");
        }
      }
      setEntry(null);
      dispatchEvent(new Event("finance-data-changed"));
      notify("Valor avulso registrado na Next - ENTREGAS.");
    } catch {
      notify("Não foi possível confirmar o valor avulso. Confira o histórico e tente novamente.");
    } finally { writing.current = false; setSaving(false); }
  }

  return <section className="panel delivery-account" aria-label="Saldo Next - ENTREGAS">
    <div className="page-head">
      <div><h2>Saldo da conta de entregas</h2><p>Líquido do diário desde a ativação da conta.</p></div>
      {!entry && card.active && <button type="button" className="primary" onClick={() => setEntry({ id: crypto.randomUUID() })}>Adicionar valor avulso</button>}
    </div>
    {error && <p role="alert">Falha ao consultar a conta. <button type="button" onClick={load}>Tentar novamente</button></p>}
    {!snapshot && !error && <p role="status">Carregando saldo…</p>}
    {snapshot && <>
      <div className="delivery-account-grid">
        <div><span>Saldo total</span><strong>{money(snapshot.balance)}</strong></div>
        <div><span>Disponível</span><strong>{money(snapshot.available)}</strong></div>
        <div className="next-held"><span>Reservado para desejos</span><strong>{money(snapshot.reserved)}</strong></div>
        <div><span>Líquido das entregas</span><strong>{money(snapshot.delivery)}</strong></div>
        <div><span>Valores avulsos</span><strong>{money(snapshot.manual)}</strong></div>
        <div><span>Compras e Pix</span><strong>{money(snapshot.used)}</strong></div>
      </div>
      {Number(snapshot.incomplete_days) > 0 && <p role="status">{snapshot.incomplete_days} dia(s) aguardando o custo de combustível no diário.</p>}
    </>}
    {entry && <form className="form" aria-label="Valor avulso da conta Next" onSubmit={addValue}>
      <fieldset disabled={saving}>
        <div className="fields">
          <label>Valor avulso<MoneyInput name="amount" required /></label>
          <label>Descrição<input name="description" placeholder="Ex.: Saldo inicial" maxLength={160} /></label>
        </div>
        <div className="form-actions">
          <button type="button" onClick={() => setEntry(null)}>Cancelar</button>
          <button className="primary">{saving ? "Salvando…" : "Registrar valor"}</button>
        </div>
      </fieldset>
    </form>}
    {reservations.length > 0 && <div className="delivery-account-additions">
      <h3>Histórico de reservas e compras de desejos</h3>
      <ul>{reservations.map(row => <li key={row.id}>
        <span>{({ reserved: "Valor reservado para", released: "Valor liberado de", purchased: "Compra com reserva de" })[row.action]} {row.description}
          <small>{new Date(row.created_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</small>
        </span><strong>{money(row.amount)}</strong>
      </li>)}</ul>
    </div>}
    {additions.length > 0 && <div className="delivery-account-additions">
      <h3>Últimos valores avulsos</h3>
      <ul>{additions.map(row => <li key={row.id}>
        <span>{row.description}</span><strong>+ {money(row.amount)}</strong>
      </li>)}</ul>
    </div>}
  </section>;
}
