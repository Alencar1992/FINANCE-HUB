import { useEffect, useState } from "react";
import { MoneyInput } from "../../components/MoneyInput";
import { supabase } from "../../lib/supabase";
import { normalizeText } from "../../lib/finance";
import { cardPurchaseModes } from "../cards/card-rules";

export function useCreditMovementOptions(ownerId, enabled) {
  const [options, setOptions] = useState({ cards: [], history: [], status: "loading" });
  useEffect(() => {
    if (!enabled || !ownerId) return;
    let active = true;
    Promise.all([
      supabase.from("cards").select("id,name,bank,active,card_type,closing_day,due_day")
        .eq("owner_id", ownerId).eq("active", true).order("name"),
      supabase.from("card_purchases").select("description,category")
        .eq("owner_id", ownerId).not("category", "is", null).order("created_at", { ascending: false }).limit(150),
    ]).then(([cards, history]) => {
      if (!active) return;
      const eligible = (cards.data || []).filter(card => cardPurchaseModes(card).includes("credit") && card.closing_day && card.due_day);
      setOptions({ cards: eligible, history: history.data || [], status: cards.error ? "error" : "ready" });
    }).catch(() => { if (active) setOptions({ cards: [], history: [], status: "error" }); });
    return () => { active = false; };
  }, [enabled, ownerId]);
  return options;
}

export function creditCategory(history, description, suggestCategory) {
  if (!description.trim()) return "";
  return history.find(row => normalizeText(row.description) === normalizeText(description))?.category
    || suggestCategory?.(description) || "";
}

export function CreditCardSelect({ options, initialCard }) {
  if (options.status === "loading") return <p role="status">Carregando cartões de crédito…</p>;
  if (options.status === "error") return <p role="alert">Não foi possível carregar seus cartões.</p>;
  if (!options.cards.length) return <p role="status">Cadastre um cartão de crédito com fechamento e vencimento em Cartões.</p>;
  return <label>Cartão de crédito
    <select name="card_id" defaultValue={options.cards.some(card => card.id === initialCard) ? initialCard : ""} required>
      <option value="">Selecione</option>
      {options.cards.map(card => <option key={card.id} value={card.id}>{card.name} · {card.bank}</option>)}
    </select>
  </label>;
}

export function SubscriptionShares({ shared, setShared }) {
  const [people, setPeople] = useState([0]);
  const [nextId, setNextId] = useState(1);
  function addPerson() {
    setPeople(rows => [...rows, nextId]);
    setNextId(id => id + 1);
  }

  return <>
    <label className="installment-toggle">
      <input type="checkbox" name="shared_subscription" checked={shared} onChange={event => setShared(event.target.checked)} />
      Assinatura dividida
    </label>
    {shared && <fieldset className="retroactive-installments">
      <legend>Pessoas que dividem a assinatura</legend>
      <label>Dia limite para pagar a parte
        <input type="number" name="share_due_day" min="1" max="31" defaultValue={31} required />
      </label>
      {people.map((id, index) => <fieldset key={id}>
        <legend>Pessoa {index + 1}</legend>
        <label>Nome<input name="participant_name" maxLength={100} required /></label>
        <div className="fields">
          <label>WhatsApp<input name="participant_phone" type="tel" maxLength={24} placeholder="(11) 99999-9999" required /></label>
          <label>Valor da parte<MoneyInput name="participant_amount" required /></label>
        </div>
        {people.length > 1 && <button type="button" onClick={() => setPeople(rows => rows.filter(row => row !== id))}>Remover pessoa {index + 1}</button>}
      </fieldset>)}
      <button type="button" disabled={people.length >= 30} onClick={addPerson}>Adicionar pessoa</button>
    </fieldset>}
  </>;
}
