import { useId, useState } from "react";
import { parseBRNumber } from "../../lib/finance";
import { CARD_TYPES, maskCardLimit } from "./card-rules";

export function CardForm({ card, onSave, onCancel, busy }) {
  const [type, setType] = useState(card?.card_type ?? "credit");
  const [limit, setLimit] = useState(() => card ? maskCardLimit(Number(card.credit_limit).toFixed(2)) : "");
  const [formError, setFormError] = useState("");
  const limitId = useId();
  const hasCredit = type !== "debit";

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim(), bank = String(form.get("bank")).trim();
    const expiry = form.get("expiry");
    const amount = hasCredit ? parseBRNumber(limit) : 0;
    if (!name || !bank || !Number.isFinite(amount) || (expiry && !/^\d{4}-(0[1-9]|1[0-2])$/.test(expiry))) {
      setFormError("Confira o nome do cartão, o banco, o limite e a validade.");
      return;
    }
    setFormError("");
    onSave({
      name, bank, card_type: type, credit_limit: amount,
      closing_day: hasCredit ? Number(form.get("closing")) : null,
      due_day: hasCredit ? Number(form.get("due")) : null,
      expiry_month: expiry ? `${expiry}-01` : null,
      color: form.get("color"),
    });
  }

  return <form className="inline-form" onSubmit={submit}>
    <label>Banco<input name="bank" defaultValue={card?.bank} maxLength={100} required /></label>
    <label>Nome do cartão<input name="name" defaultValue={card?.name} maxLength={100} required /></label>
    <label>Tipo de cartão<select value={type} onChange={event => setType(event.target.value)}>
      {Object.entries(CARD_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <label>Validade do cartão (opcional)<input name="expiry" type="month" min="1900-01" max="9999-12" defaultValue={card?.expiry_month?.slice(0, 7)} /></label>
    <div hidden={!hasCredit} style={{ display: hasCredit ? "contents" : "none" }}>
      <div className="card-limit-field"><label htmlFor={limitId}>Limite de crédito (R$)</label><input id={limitId} name="limit" value={limit} inputMode="numeric" placeholder="0,00" aria-describedby={`${limitId}-hint`} disabled={!hasCredit} required={hasCredit} onChange={event => {
        const input = event.target.value;
        const next = input.length < limit.length && !/[1-9]/.test(input) ? "" : maskCardLimit(input);
        if (next != null) setLimit(next);
      }} /><small id={`${limitId}-hint`}>Digite só os números. Ex.: 113010 vira 1.130,10.</small></div>
      <label>Dia do fechamento da fatura<input name="closing" type="number" min="1" max="31" defaultValue={card?.closing_day ?? ""} disabled={!hasCredit} required={hasCredit} /></label>
      <label>Dia do vencimento da fatura<input name="due" type="number" min="1" max="31" defaultValue={card?.due_day ?? ""} disabled={!hasCredit} required={hasCredit} /></label>
    </div>
    <label>Cor<input name="color" type="color" defaultValue={card?.color || "#6445ed"} /></label>
    {formError && <p className="wide" role="alert">{formError}</p>}
    <div className="form-actions">
      <button type="button" disabled={busy} onClick={onCancel}>Cancelar</button>
      <button className="primary" disabled={busy}>{card ? "Salvar alterações" : "Salvar cartão"}</button>
    </div>
  </form>;
}
