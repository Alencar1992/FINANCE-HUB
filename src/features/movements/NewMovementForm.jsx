import { useRef, useState } from "react";
import { MoneyInput } from "../../components/MoneyInput";
import { installmentAmount, money, parseBRNumber } from "../../lib/finance";
import { DebtPersonField, useDebtPeople } from "../debts/DebtPeople";
import { getRetroactiveObligation, localObligationDate, obligationInstallmentAmount } from "./obligation-schedule";
import "./retroactive-installments.css";

export function NewMovementForm({ onSave, findPhone, onCancel, onBusy }) {
  const { people, defaultId } = useDebtPeople();
  const [type, setType] = useState("in");
  const [total, setTotal] = useState("");
  const [phone, setPhone] = useState(null);
  const [debtor, setDebtor] = useState(null);
  const [parcelled, setParcelled] = useState(false);
  const [count, setCount] = useState(2);
  const [date, setDate] = useState(localObligationDate);
  const [retroactive, setRetroactive] = useState(false);
  const [paymentHistory, setPaymentHistory] = useState("");
  const [paidInstallments, setPaidInstallments] = useState("");
  const [recurring, setRecurring] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const request = useRef(null);
  const debt = type === "payable" || type === "receivable";
  const retroactiveDebt = debt && parcelled && retroactive;
  const currentDate = localObligationDate();
  const totalValue = parseBRNumber(total) || 0;
  const installmentCount = Number(count);
  const preview = retroactiveDebt ? getRetroactiveObligation({
    total: totalValue, installments: installmentCount, firstDueDate: date, today: currentDate, paymentHistory, paidInstallments,
  }) : null;
  const regularInstallment = debt && installmentCount >= 2 && Math.round(totalValue * 100) >= installmentCount
    ? obligationInstallmentAmount(totalValue, installmentCount) : installmentAmount(totalValue, count);

  function resetHistory() {
    setPaymentHistory("");
    setPaidInstallments("");
  }

  async function submit(event) {
    event.preventDefault();
    if (pending.current || (retroactiveDebt && !preview)) return;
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
      <select name="type" value={type} onChange={event => { if (request.current) return; setType(event.target.value); setRecurring(false); setPhone(null); setDebtor(null); setRetroactive(false); resetHistory(); }} disabled={saving || Boolean(request.current)}>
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
    <label className="installment-toggle"><input type="checkbox" checked={parcelled} disabled={recurring} onChange={event => { setParcelled(event.target.checked); setRetroactive(false); resetHistory(); }} />Parcelar este valor</label>
    {!debt && <label className="installment-toggle"><input name="recurring" type="checkbox" checked={recurring} onChange={event => { setRecurring(event.target.checked); if (event.target.checked) setParcelled(false); }} />Movimentação recorrente mensal</label>}
    {!debt && recurring && <label>Dia mensal do vencimento<input name="recurrence_day" type="number" min="1" max="31" defaultValue={new Date().getDate()} required /></label>}
    {parcelled ? <div className="installment-box">
      <label>Quantidade de parcelas<input name="installments" type="number" min="2" max="120" value={count} onChange={event => { setCount(event.target.value); resetHistory(); }} required /></label>
      <div><span>Valor estimado da parcela</span><strong>{money(regularInstallment)}</strong></div>
    </div> : <input type="hidden" name="installments" value="1" />}
    <label>{debt ? "Primeiro vencimento" : "Data inicial"}<input name="date" type="date" required value={date} max={retroactiveDebt ? currentDate : undefined} onChange={event => { setDate(event.target.value); resetHistory(); }} /></label>
    {debt && parcelled && <label className="installment-toggle"><input name="retroactive" type="checkbox" checked={retroactive} onChange={event => { setRetroactive(event.target.checked); resetHistory(); }} />Dívida retroativa</label>}
    {retroactiveDebt && <>
      <fieldset className="retroactive-installments">
        <legend>As parcelas dos meses anteriores estão pagas?</legend>
        <label className="installment-toggle"><input type="radio" name="payment_history" value="previous-months" checked={paymentHistory === "previous-months"} onChange={event => setPaymentHistory(event.target.value)} required />Sim, até o mês anterior</label>
        <label className="installment-toggle"><input type="radio" name="payment_history" value="none" checked={paymentHistory === "none"} onChange={event => setPaymentHistory(event.target.value)} />Não, nenhuma foi paga</label>
        <label className="installment-toggle"><input type="radio" name="payment_history" value="custom" checked={paymentHistory === "custom"} onChange={event => setPaymentHistory(event.target.value)} />Informar a quantidade exata</label>
        {paymentHistory === "custom" && <label>Parcelas já pagas<input name="paid_installments" type="number" min="0" max={count} step="1" value={paidInstallments} onChange={event => setPaidInstallments(event.target.value)} required /></label>}
        <small>A confirmação automática não inclui o mês atual. O cadastro não movimenta o caixa.</small>
      </fieldset>
      {date > currentDate && <small>Para registrar uma dívida retroativa, informe um primeiro vencimento até hoje.</small>}
      {preview && <div className="installment-box" aria-live="polite">
        <div><span>{preview.paid_installments} pagas · {installmentCount - preview.paid_installments} pendentes</span><strong>Saldo em aberto: {money(preview.remaining_amount)}</strong></div>
        <div><span>Já pago: {money(Math.round((preview.total_amount - preview.remaining_amount) * 100) / 100)}</span>
          <strong>{preview.next_due_date ? `${preview.next_due_date.split("-").reverse().join("/")}${preview.status === "overdue" ? " · Vencida" : " · Próximo vencimento"}` : "Quitada · Sem próximo vencimento"}</strong></div>
      </div>}
    </>}
    <label>Observações<textarea name="notes" /></label>
    <div className="form-actions"><button type="button" onClick={onCancel} disabled={saving}>Cancelar</button><button className="primary" disabled={saving || (retroactiveDebt && !preview)}>{saving ? "Salvando…" : "Salvar lançamento"}</button></div>
  </form>;
}
