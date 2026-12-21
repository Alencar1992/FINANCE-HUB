import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, ExternalLink, Gift, Heart, Plus, X } from "lucide-react";
import { MoneyInput } from "../../components/MoneyInput";
import { money, parseBRNumber, installmentAmount } from "../../lib/finance";
import { DebtPersonField } from "../debts/DebtPeople";
import { fetchDeliveryDays } from "../deliveries/delivery-service";
import { financeDate } from "../subscriptions/subscription-rules";
import { supabase } from "../../lib/supabase";
import { deliveryPace, estimateWish, recentDeliveryPeriod } from "./wish-rules";
import { confirmWishPurchase, fetchWishes, repayWish, reserveWishOnNext, saveWish } from "./wish-service";
import { displayWishUrl, wishMetadata } from "./wish-media";
import { WishPhoto } from "./WishPhoto";
import { WishMediaFields } from "./WishMediaFields";
import "./wishes.css";

const methods = { credit: "Crédito", debit: "Débito", pix: "Pix" };
const sources = { cash: "Saldo principal", reserve: "Reserva", deliveries: "Next - ENTREGAS" };
const dateLabel = value => value?.split("-").reverse().join("/");
const shortNumber = value => value < 0.1 ? "< 0,1" : value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

function WishPurchaseForm({ item, cards, onSave, onCancel, busy }) {
  const [method, setMethod] = useState("pix");
  const [source, setSource] = useState(item.next_reserved > 0 && cards.some(card => card.delivery_account_since) ? "deliveries" : "cash");
  const [amount, setAmount] = useState("");
  const [count, setCount] = useState(1);
  const creditCards = cards.filter(card => card.card_type !== "debit" && card.closing_day && card.due_day);
  const deliveryCard = cards.find(card => card.delivery_account_since);
  const value = amount === "" ? Number(item.estimated_amount) : parseBRNumber(amount);

  function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({
      method, source: method === "credit" ? null : source, date: form.get("date"),
      amount: parseBRNumber(form.get("amount")), installments: method === "credit" ? Number(count) : 1,
      cardId: method === "credit" ? form.get("card_id") : source === "deliveries" ? deliveryCard?.id : null,
      personId: method === "credit" ? form.get("responsible_id") : null,
    });
  }

  return <form className="form wish-form" aria-label="Registrar compra do desejo" onSubmit={submit}>
    <h3>Registrar compra de {item.description}</h3>
    <fieldset disabled={busy}>
      <div className="wish-fields">
        <label>Valor pago<MoneyInput name="amount" defaultValue={item.estimated_amount} onValueChange={setAmount} required /></label>
        <label>Data da compra<input name="date" type="date" defaultValue={financeDate()} max={financeDate()} required /></label>
        <label>Forma de pagamento<select value={method} onChange={e => setMethod(e.target.value)}>
          {Object.entries(methods).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select></label>
        {method === "credit" ? <>
          <label>Cartão de crédito<select name="card_id" required>
            <option value="">Selecione o cartão</option>
            {creditCards.map(card => <option key={card.id} value={card.id}>{card.name} · {card.bank}</option>)}
          </select></label>
          <DebtPersonField />
          <label>Parcelas<input name="installments" type="number" min="1" max="120" step="1" value={count} onChange={e => setCount(e.target.value)} required /></label>
        </> : <label>De onde saiu o dinheiro?<select value={source} onChange={e => setSource(e.target.value)}>
          <option value="cash">Saldo principal</option><option value="reserve">Reserva</option>
          {deliveryCard && <option value="deliveries">Next - ENTREGAS</option>}
        </select></label>}
      </div>
      {method === "credit" && count > 0 && value > 0 && <p>Aprox. {money(installmentAmount(value, count))} por parcela, na fatura do cartão.</p>}
      {method !== "credit" && source === "reserve" && <p>O valor será descontado da reserva e ficará pendente de reposição.</p>}
      <div className="form-actions">
        <button type="button" onClick={onCancel}>Cancelar</button>
        <button className="primary" disabled={method === "credit" && creditCards.length === 0}>{busy ? "Registrando…" : "Registrar compra"}</button>
      </div>
    </fieldset>
  </form>;
}

function NextReservationForm({ item, busy, onSave }) {
  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState("partial");
  const reserved = Number(item.next_reserved || 0);
  function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = mode === "total" ? Number(item.estimated_amount) : parseBRNumber(data.get("amount"));
    if (amount > 0) onSave(amount, () => setEditing(false));
  }
  return <div className="wish-next">
    <label className="installment-toggle">
      <input type="checkbox" checked={reserved > 0 || editing} disabled={busy} onChange={event => {
        if (event.target.checked) setEditing(true);
        else if (reserved > 0) onSave(0, () => setEditing(false));
        else setEditing(false);
      }} /> Usar dinheiro da conta Next
    </label>
    {reserved > 0 && !editing && <button type="button" disabled={busy} onClick={() => setEditing(true)}>Alterar valor reservado</button>}
    {editing && <form className="form" aria-label={`Reservar na Next para ${item.description}`} onSubmit={submit}>
      <label>Quanto reservar?<select disabled={busy} value={mode} onChange={event => setMode(event.target.value)}>
        <option value="partial">Parte do preço</option>
        <option value="total">Preço total · {money(item.estimated_amount)}</option>
      </select></label>
      {mode === "partial" && <label>Valor a reservar<MoneyInput name="amount" defaultValue={reserved || undefined} disabled={busy} required /></label>}
      <p>O valor fica separado do saldo disponível da Next até você comprar ou liberar a reserva.</p>
      <div className="form-actions">
        <button type="button" disabled={busy} onClick={() => setEditing(false)}>Cancelar</button>
        <button className="primary" disabled={busy}>Reservar valor</button>
      </div>
    </form>}
  </div>;
}

export function WishesModule({ ownerId, notify, onOpenCards }) {
  const [items, setItems] = useState([]);
  const [cards, setCards] = useState([]);
  const [pace, setPace] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [editor, setEditor] = useState(null);
  const [purchase, setPurchase] = useState(null);
  const [repayment, setRepayment] = useState(null);
  const [view, setView] = useState("planned");
  const [detailId, setDetailId] = useState(null);
  const [descriptionDraft, setDescriptionDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const inFlight = useRef(false);
  const latest = useRef(0);
  const detailPanel = useRef(null);
  const formPanel = useRef(null);

  const load = useCallback(async () => {
    const seq = ++latest.current;
    const results = await Promise.allSettled([
      fetchWishes(ownerId),
      supabase.from("cards").select("id,name,bank,delivery_account_since,card_type,closing_day,due_day")
        .eq("owner_id", ownerId).eq("active", true).order("name"),
      fetchDeliveryDays(ownerId, recentDeliveryPeriod(financeDate())),
    ]);
    if (seq !== latest.current) return;
    const [wishlist, options, days] = results;
    setError(wishlist.status !== "fulfilled" || options.status !== "fulfilled" || Boolean(options.value?.error));
    if (wishlist.status === "fulfilled") setItems(wishlist.value);
    if (options.status === "fulfilled" && !options.value.error) setCards(options.value.data || []);
    setPace(days.status === "fulfilled" ? deliveryPace(days.value || []) : null);
    setLoading(false);
  }, [ownerId]);

  useEffect(() => {
    load();
    addEventListener("finance-data-changed", load);
    return () => { latest.current++; removeEventListener("finance-data-changed", load); };
  }, [load]);

  useEffect(() => {
    if (detailId && detailPanel.current) {
      detailPanel.current.focus({ preventScroll: true });
      detailPanel.current.scrollIntoView?.({ block: "nearest" });
    }
  }, [detailId]);
  useEffect(() => {
    if (editor || purchase || repayment) formPanel.current?.scrollIntoView?.({ block: "nearest" });
  }, [editor, purchase, repayment]);

  async function run(operation, message) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFormError("");
    try {
      await operation();
      dispatchEvent(new Event("finance-data-changed"));
      notify(message);
    } catch (e) {
      setFormError(e.code === "23514" || e instanceof Error ? e.message : "Não foi possível confirmar. Confira os dados e tente novamente.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function startEdit(item) {
    setPurchase(null); setRepayment(null); setFormError("");
    if (!item) { setView("planned"); setDetailId(null); }
    setDescriptionDraft(item?.description || "");
    setEditor(item ? { ...item, existing: true } : { id: crypto.randomUUID() });
  }

  function submitWish(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const description = String(form.get("description") || "").trim();
    const amount = parseBRNumber(form.get("amount"));
    if (!description || !(amount > 0)) { setFormError("Informe o que você quer comprar e um valor maior que zero."); return; }
    if (amount < Number(editor.next_reserved || 0)) { setFormError("Libere parte da reserva na Next antes de reduzir o preço."); return; }
    let metadata;
    try {
      metadata = wishMetadata({ product: form.get("product_url"), store: form.get("store_name"), image: form.get("image_url"), source: form.get("image_source_url"), credit: form.get("image_credit"), isGift: form.get("is_gift") === "on", recipient: form.get("gift_recipient") });
    } catch (e) { setFormError(e.message); return; }
    const fields = { description, estimated_amount: amount, target_date: form.get("target_date") || null, ...metadata };
    return run(async () => {
      const id = await saveWish(ownerId, editor.id, fields, editor.existing);
      setEditor(null);
      if (form.get("bought")) setPurchase({ ...fields, id });
    }, "Desejo salvo.");
  }

  function submitPurchase(fields) {
    if (!(fields.amount > 0) || (fields.method === "credit" && (!fields.cardId || !fields.personId || fields.personId === "other"))) {
      setFormError("Confira o valor, o cartão e o responsável pela compra."); return;
    }
    return run(async () => {
      await confirmWishPurchase(purchase.id, fields);
      setPurchase(null);
      setDetailId(null);
    }, "Compra registrada.");
  }

  function submitRepayment(event) {
    event.preventDefault();
    const source = new FormData(event.currentTarget).get("source");
    return run(async () => { await repayWish(repayment.id, source); setRepayment(null); }, "Reposição registrada na reserva.");
  }

  const planned = items.filter(item => !item.payment_method);
  const conquered = items.filter(item => item.payment_method);
  const outstanding = items.filter(item => item.funding_source === "reserve" && !item.reserve_repayment_id)
    .reduce((sum, item) => sum + Math.round(Number(item.purchase_amount) * 100), 0) / 100;
  const visible = view === "planned" ? planned : conquered;
  const selected = visible.find(item => item.id === detailId);
  function switchView(next) {
    setView(next); setDetailId(null); setEditor(null); setPurchase(null); setRepayment(null); setFormError("");
  }

  return <div className="wish-page">
    <section className="page-panel wish-panel">
      <div className="page-head">
        <div><h2>Minha lista de desejos</h2><p>Planeje suas próximas conquistas e acompanhe o que já comprou.</p></div>
        <button className="primary" type="button" onClick={() => startEdit(null)} disabled={busy}><Plus />Novo desejo</button>
      </div>
      <div className="wish-summary">
        <div><span>Quantidade de desejos</span><strong>{planned.length}</strong></div>
        <div><span>Total dos desejos</span><strong>{money(planned.reduce((sum, i) => sum + Math.round(Number(i.estimated_amount) * 100), 0) / 100)}</strong></div>
        <div><span>A repor na reserva</span><strong>{money(outstanding)}</strong></div>
      </div>
      {error && <p role="alert">Alguns dados não carregaram. <button type="button" onClick={load}>Tentar novamente</button></p>}
      {loading && <p role="status">Carregando desejos…</p>}
      {formError && <p className="form-error" role="alert">{formError}</p>}
      <div ref={formPanel} className="wish-editor-area">
      {editor && <form key={editor.id} className="form wish-form" aria-label="Cadastrar desejo" onSubmit={submitWish}>
        <div className="panel-title"><h3>{editor.existing ? "Editar desejo" : "Novo desejo"}</h3>
          <button type="button" aria-label="Fechar cadastro" disabled={busy} onClick={() => { setEditor(null); setFormError(""); }}><X /></button></div>
        <fieldset disabled={busy}>
          <label>O que você quer comprar?<input name="description" maxLength={160} value={descriptionDraft} onChange={event => setDescriptionDraft(event.target.value)} placeholder="Ex.: Controle do Xbox" required /></label>
          <WishMediaFields item={editor} name={descriptionDraft} busy={busy} />
          <div className="wish-fields">
            <label>Valor estimado<MoneyInput name="amount" defaultValue={editor.estimated_amount} required /></label>
            <label>Quando quer comprar?<input type="date" name="target_date" defaultValue={editor.target_date || ""} /></label>
          </div>
          <label className="installment-toggle"><input name="bought" type="checkbox" />Já comprei</label>
          <div className="form-actions"><button className="primary">{busy ? "Salvando…" : "Salvar desejo"}</button></div>
        </fieldset>
      </form>}
      {purchase && <WishPurchaseForm key={purchase.id} item={purchase} cards={cards} onSave={submitPurchase} busy={busy}
        onCancel={() => { setPurchase(null); setFormError(""); }} />}
      {repayment && <form className="form wish-form" aria-label="Repor a reserva" onSubmit={submitRepayment}>
        <h3>Repor {money(Number(repayment.purchase_amount))} na reserva</h3>
        <fieldset disabled={busy}>
          <label>Origem da reposição<select name="source" required defaultValue="">
            <option value="">Selecione</option><option value="cash">Saiu do saldo principal</option>
            <option value="external">Valor reposto com dinheiro externo</option>
          </select></label>
          <div className="form-actions"><button type="button" onClick={() => { setRepayment(null); setFormError(""); }}>Cancelar</button>
            <button className="primary">{busy ? "Registrando…" : "Confirmar reposição"}</button></div>
        </fieldset>
      </form>}
      </div>
      <div className="wish-controls">
        <div className="wish-tabs" role="group" aria-label="Situação dos desejos">
          <button type="button" aria-pressed={view === "planned"} disabled={busy} onClick={() => switchView("planned")}><Heart />Meus desejos <span>{planned.length}</span></button>
          <button type="button" aria-pressed={view === "bought"} disabled={busy} onClick={() => switchView("bought")}><CheckCircle2 />Conquistado <span>{conquered.length}</span></button>
        </div>
      </div>
      {selected && (() => {
          const item = selected;
          const bought = Boolean(item.payment_method);
          const reserved = Number(item.next_reserved || 0);
          const remaining = Math.max(0, Math.round((Number(item.estimated_amount) - reserved) * 100) / 100);
          const estimate = estimateWish(remaining, pace);
          const paid = item.credit?.status === "paid" || (item.credit && item.credit.paid_installments >= item.credit.installment_count);
          const purchasedAmount = Number(item.credit?.total_amount ?? item.expense?.amount ?? item.purchase_amount);
          const canceled = item.credit?.status === "cancelled" || item.expense?.status === "cancelled";
          const productUrl = displayWishUrl(item.product_url);
          const sourceUrl = displayWishUrl(item.image_source_url);
          return <section key={item.id} className="wish-detail" ref={detailPanel} tabIndex={-1} aria-label={`Detalhes de ${item.description}`}>
            <div className="wish-detail-heading"><div><small>Detalhes</small><h4>{item.description}</h4></div><button type="button" aria-label="Fechar detalhes" onClick={() => setDetailId(null)}><X /></button></div>
            <div className="wish-detail-meta"><div><span>{bought ? "Valor pago" : "Valor estimado"}</span><strong>{money(bought ? purchasedAmount : Number(item.estimated_amount))}</strong></div>
            {item.store_name && <div><span>Loja</span><strong>{item.store_name}</strong></div>}
            <div><span>{item.gift_recipient ? "Presente para" : "Destinatário"}</span><strong>{item.gift_recipient || "Para mim"}</strong></div></div>
            {productUrl && <a className="wish-external" href={productUrl} target="_blank" rel="noopener noreferrer"><ExternalLink />Abrir produto</a>}
            {sourceUrl && <p className="wish-credit-source"><a href={sourceUrl} target="_blank" rel="noopener noreferrer">Fonte da foto</a>{item.image_credit ? ` · ${item.image_credit}` : ""}</p>}
            {!bought ? <>
              {item.target_date && <p>Quero comprar até <strong>{dateLabel(item.target_date)}</strong></p>}
              <dl className="wish-estimate">
                <div><dt>Reservado na Next</dt><dd>{money(reserved)}</dd></div>
                <div><dt>Falta juntar</dt><dd>{money(remaining)}</dd></div>
              </dl>
              {remaining === 0 ? <p>Preço totalmente reservado.</p>
                : estimate ? <div className="wish-projection">
                  <strong>{estimate.days} {estimate.days === 1 ? "dia de entrega" : "dias de entrega"} para juntar {money(remaining)}</strong>
                  <p>Estimativa de calendário: {shortNumber(estimate.weeks)} semana(s), ou {shortNumber(estimate.months)} mês(es), mantendo o ritmo dos últimos 30 dias.</p>
                  <small>Base: {pace.days} dia(s) de entrega e {money(pace.net / pace.days)} líquidos por dia trabalhado. A data desejada é sua meta de compra.</small>
                </div> : <p>Registre entregas com ganho líquido positivo para estimar quanto tempo falta.</p>}
              {cards.some(card => card.delivery_account_since) && <NextReservationForm item={item} busy={busy}
                onSave={(amount, done) => {
                  if (amount > Number(item.estimated_amount)) { setFormError("O valor supera o preço do desejo."); return; }
                  run(async () => { await reserveWishOnNext(item.id, amount); await load(); done(); },
                    amount ? "Valor reservado na Next." : "Valor devolvido ao saldo disponível da Next.");
                }} />}
              <div className="wish-actions">
                <button type="button" disabled={busy} onClick={() => startEdit(item)}>Editar</button>
                <button type="button" className="primary" disabled={busy} onClick={() => {
                  setEditor(null); setRepayment(null); setFormError(""); setPurchase(item);
                }}>Registrar compra</button>
              </div>
            </> : <>
              <p>{canceled ? "Compra cancelada" : `Compra em ${dateLabel(item.purchase_date)}`} · {methods[item.payment_method]}
                {item.funding_source && ` · ${sources[item.funding_source]}`}</p>
              {item.payment_method === "credit" && item.credit && <div className="wish-credit">
                <p><strong>{item.purchase_card?.name || "Cartão"}</strong> · {item.credit.paid_installments}/{item.credit.installment_count} parcelas pagas</p>
                {paid ? <p>Fatura quitada</p> : !canceled && <p>Próxima parcela de {money(Number(item.credit.installment_amount))} em {dateLabel(item.credit.first_due_date)}</p>}
                <button type="button" onClick={onOpenCards}>Abrir Cartões</button>
              </div>}
              {((item.payment_method === "credit" && !item.credit) ||
                (item.payment_method !== "credit" && item.funding_source !== "reserve" && !item.expense)) &&
                <p>Lançamento vinculado foi removido.</p>}
              {item.funding_source === "reserve" && (item.reserve_repayment_id
                ? <p>Valor reposto na reserva.</p>
                : <div className="wish-credit"><p>A repor na reserva · <strong>{money(purchasedAmount)}</strong></p>
                  <button type="button" disabled={busy} onClick={() => {
                    setEditor(null); setPurchase(null); setFormError(""); setRepayment(item);
                  }}>Repor na reserva</button></div>)}
            </>}
          </section>;
      })()}
      <div className="wish-items">
        {visible.map(item => {
          const purchasedAmount = Number(item.credit?.total_amount ?? item.expense?.amount ?? item.purchase_amount);
          const canceled = item.credit?.status === "cancelled" || item.expense?.status === "cancelled";
          return <article className="wish-card" key={item.id}>
            <WishPhoto url={item.image_url} name={item.description} />
            <div className="wish-card-body"><h3>{item.description}</h3>
              {view === "bought" && <div className="wish-conquered-meta">
                <strong>{money(purchasedAmount)}</strong>
                <dl><div><dt>Pagamento</dt><dd>{methods[item.payment_method]}</dd></div><div><dt>Compra</dt><dd>{dateLabel(item.purchase_date)}</dd></div></dl>
                {item.gift_recipient && <span className="wish-recipient"><Gift />{item.gift_recipient}</span>}
                {canceled && <small>Compra cancelada</small>}
              </div>}
              <button className="wish-detail-button" type="button" aria-label={`Detalhes de ${item.description}`} aria-expanded={detailId === item.id} disabled={busy} onClick={() => { setDetailId(detailId === item.id ? null : item.id); setFormError(""); }}>Detalhes <ArrowRight /></button>
            </div>
          </article>;
        })}
      </div>
      {!loading && !error && visible.length === 0 && <div className="wish-empty">{view === "planned" ? <><Heart /><h3>O próximo desejo começa aqui</h3><p>Adicione um produto que você quer conquistar.</p></> : <><CheckCircle2 /><h3>Suas conquistas vão aparecer aqui</h3><p>Registre uma compra para guardar o histórico.</p></>}</div>}
    </section>
  </div>;
}
