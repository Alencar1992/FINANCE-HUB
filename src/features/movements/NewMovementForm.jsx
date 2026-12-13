import { useRef, useState } from "react";
import { MoneyInput } from "../../components/MoneyInput";
import { installmentAmount, money, parseBRNumber } from "../../lib/finance";
import { DebtPersonField, useDebtPeople } from "../debts/DebtPeople";

const today = () => new Date().toLocaleDateString("sv-SE");

export function NewMovementForm({ onSave, findPhone, onCancel, onBusy }) {
  const { people, defaultId } = useDebtPeople();
  const [type, setType] = useState("in");
  const [total, setTotal] = useState("");
  const [phone, setPhone] = useState(null);
  const [debtor, setDebtor] = useState(null);
  const [parcelled, setParcelled] = useState(false);
  const [count, setCount] = useState(2);
  const [recurring, setRecurring] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const request = useRef(null);
  const debt = type === "payable" || type === "receivable";

  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    const form = new FormData(event.currentTarget);
    form.set("type", type);
    pending.current = true;
    setSaving(true);
    onBusy?.(true);
    try {
      request.current ??= { id: crypto.randomUUID() };
      const saved = await onSave(form, request.current.id);
      if (saved === false) request.current = null;
    } finally {
      pending.current = false;
      setSaving(false);
      onBusy?.(false);
    }
  }

  return <form aria-label="Novo lançamento" className="form" onSubmit={submit}>
    <label>Tipo de lançamento
      <select name="type" value={type} onChange={event => { if (request.current) return; setType(event.target.value); setRecurring(false); setPhone(null); setDebtor(null); }} disabled={saving || Boolean(request.current)}>
        <option value="in">Entrada</option><option value="out">Saída</option>
        <option value="payable">Eu devo</option><option value="receivable">Me devem</option>
      </select>
    </label>
    {type === "payable" && <label>Nome do credor<input name="counterparty" required maxLength={160}/></label>}
    {debt && <DebtPersonField key={type} onSelect={type === "receivable" ? name => { setDebtor(name); setPhone(null); } : undefined} />}
    <label>Descrição<input name="name" required maxLength={160} placeholder="Ex.: Venda, mercado, salário" /></label>
    <div className="fields">
      <label>Categoria<input name="cat" placeholder={debt ? "Opcional" : "Automática ou digite"} maxLength={100} /></label>
      <label>Valor total<MoneyInput name="total" value={total} onValueChange={setTotal} required placeholder="0,00" /></label>
    </div>
    {type === "receivable" && <label>WhatsApp<input name="phone" value={phone ?? findPhone?.(debtor ?? people.find(person => person.id === defaultId)?.name ?? "") ?? ""} onChange={event => setPhone(event.target.value)} inputMode="tel" placeholder="5511999999999" /></label>}
    <label className="installment-toggle"><input type="checkbox" checked={parcelled} disabled={recurring} onChange={event => setParcelled(event.target.checked)} />Parcelar este valor</label>
    {!debt && <label className="installment-toggle"><input name="recurring" type="checkbox" checked={recurring} onChange={event => { setRecurring(event.target.checked); if (event.target.checked) setParcelled(false); }} />Movimentação recorrente mensal</label>}
    {!debt && recurring && <label>Dia mensal do vencimento<input name="recurrence_day" type="number" min="1" max="31" defaultValue={new Date().getDate()} required /></label>}
    {parcelled ? <div className="installment-box">
      <label>Quantidade de parcelas<input name="installments" type="number" min="2" max="120" value={count} onChange={event => setCount(event.target.value)} required /></label>
      <div><span>Valor estimado da parcela</span><strong>{money(installmentAmount(parseBRNumber(total) || 0, count))}</strong></div>
    </div> : <input type="hidden" name="installments" value="1" />}
    <label>{debt ? "Primeiro vencimento" : "Data inicial"}<input name="date" type="date" required defaultValue={today()} /></label>
    <label>Observações<textarea name="notes" /></label>
    <div className="form-actions"><button type="button" onClick={onCancel} disabled={saving}>Cancelar</button><button className="primary" disabled={saving}>{saving ? "Salvando…" : "Salvar lançamento"}</button></div>
  </form>;
}
