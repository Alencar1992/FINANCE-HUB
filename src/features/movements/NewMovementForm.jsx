import { useRef, useState } from "react";
import { MoneyInput } from "../../components/MoneyInput";
import { installmentAmount, money, parseBRNumber } from "../../lib/finance";
import { DebtPersonField, useDebtPeople } from "../debts/DebtPeople";
import { getRetroactiveObligation, localObligationDate, obligationInstallmentAmount } from "./obligation-schedule";
import { CreditCardSelect, SubscriptionShares, creditCategory, useCreditMovementOptions } from "./CreditMovementFields";
import { financeDate } from "../subscriptions/subscription-rules";
import "./retroactive-installments.css";

export function NewMovementForm({ onSave, findPhone, onCancel, onBusy, ownerId, initialCard, suggestCreditCategory }) {
  const { people, defaultId } = useDebtPeople();
  const [type, setType] = useState(initialCard ? "credit" : "in");
  const [description, setDescription] = useState("");
  const [customCategory, setCustomCategory] = useState("");
  const [creditMonthly, setCreditMonthly] = useState(false);
  const [shared, setShared] = useState(false);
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
  const credit = type === "credit";
  const creditOptions = useCreditMovementOptions(ownerId, credit);
  const category = customCategory || creditCategory(creditOptions.history, description, suggestCreditCategory);
  const automaticSubscription = category.trim().toLocaleLowerCase("pt-BR") === "assinaturas";
  const creditSubscription = credit && (creditMonthly || automaticSubscription);
  const showInstallments = parcelled && !creditSubscription;
  const creditToday = financeDate();
  const retroactiveCredit = credit && !creditSubscription && retroactive;
  const creditRetroactiveInvalid = retroactiveCredit && (!date || date >= creditToday || !paymentHistory
    || (paymentHistory === "custom" && (paidInstallments === "" || Number(paidInstallments) > (showInstallments ? Number(count) : 1))));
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
    if (pending.current || (retroactiveDebt && !preview) || creditRetroactiveInvalid || (credit && !creditOptions.cards.length)) return;
    const form = new FormData(event.currentTarget);
    form.set("type", type);
    if (creditSubscription) form.set("card_subscription", "on");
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
      <select name="type" value={type} onChange={event => { if (request.current) return; setType(event.target.value); setRecurring(false); setCreditMonthly(false); setShared(false); setCustomCategory(""); setPhone(null); setDebtor(null); setRetroactive(false); resetHistory(); }} disabled={saving || Boolean(request.current)}>
        <option value="in">Entrada</option><option value="out">Saída</option>
        <option value="payable">Eu devo</option><option value="receivable">Me devem</option>
        {ownerId && <option value="credit">Compra no cartão de crédito</option>}
      </select>
    </label>
    {type === "payable" && <label>Nome do credor<input name="counterparty" required maxLength={160}/></label>}
    {credit && <CreditCardSelect options={creditOptions} initialCard={initialCard} />}
    {(debt || credit) && <DebtPersonField key={type} onSelect={type === "receivable" ? name => { setDebtor(name); setPhone(null); } : undefined} />}
    <label>Descrição<input name="name" required maxLength={160} value={description} onChange={event => setDescription(event.target.value)} placeholder={credit ? "Ex.: Netflix ou mercado" : "Ex.: Venda, mercado, salário"} /></label>
    <div className="fields">
      {credit ? <label>Categoria
        <input name="cat" list="credit-movement-categories" value={category} onChange={event => setCustomCategory(event.target.value)} placeholder="Sugestão automática ou digite" maxLength={100} />
        <datalist id="credit-movement-categories">
          {[...new Set(["Assinaturas", "Alimentação", "Moradia", "Transporte", "Saúde", "Educação", "Lazer", ...creditOptions.history.map(row => row.category)])].map(value => <option key={value} value={value} />)}
        </datalist>
      </label> : <label>Categoria<input name="cat" placeholder={debt ? "Opcional" : "Automática ou digite"} maxLength={100} /></label>}
      <label>Valor total<MoneyInput name="total" value={total} onValueChange={setTotal} required placeholder="0,00" /></label>
    </div>
    {type === "receivable" && <label>WhatsApp<input name="phone" value={phone ?? findPhone?.(debtor ?? people.find(person => person.id === defaultId)?.name ?? "") ?? ""} onChange={event => setPhone(event.target.value)} inputMode="tel" placeholder="5511999999999" /></label>}
    {credit && <label className="installment-toggle"><input type="checkbox" checked={creditSubscription} disabled={automaticSubscription}
      onChange={event => { setCreditMonthly(event.target.checked); if (event.target.checked) { setParcelled(false); setRetroactive(false); resetHistory(); } }} />Assinatura recorrente mensal</label>}
    {creditSubscription && <SubscriptionShares shared={shared} setShared={setShared} />}
    {!creditSubscription && <label className="installment-toggle"><input type="checkbox" checked={parcelled} disabled={recurring} onChange={event => { setParcelled(event.target.checked); if (!credit) setRetroactive(false); resetHistory(); }} />Parcelar este valor</label>}
    {credit && !creditSubscription && <label className="installment-toggle">
      <input name="retroactive_credit" type="checkbox" checked={retroactiveCredit} onChange={event => { setRetroactive(event.target.checked); resetHistory(); }} />
      Lançamento retroativo
    </label>}
    {!debt && !credit && <label className="installment-toggle"><input name="recurring" type="checkbox" checked={recurring} onChange={event => { setRecurring(event.target.checked); if (event.target.checked) setParcelled(false); }} />Movimentação recorrente mensal</label>}
    {!debt && !credit && recurring && <label>Dia mensal do vencimento<input name="recurrence_day" type="number" min="1" max="31" defaultValue={new Date().getDate()} required /></label>}
    {showInstallments ? <div className="installment-box">
      <label>Quantidade de parcelas<input name="installments" type="number" min="2" max="120" value={count} onChange={event => { setCount(event.target.value); resetHistory(); }} required /></label>
      <div><span>Valor estimado da parcela</span><strong>{money(regularInstallment)}</strong></div>
    </div> : <input type="hidden" name="installments" value="1" />}
    <label>{credit ? (retroactiveCredit ? "Data original da compra" : "Data da compra") : debt ? "Primeiro vencimento" : "Data inicial"}<input name="date" type="date" required value={credit && date > creditToday ? creditToday : date} min={creditSubscription ? creditToday.slice(0, 7) + "-01" : undefined} max={credit ? creditToday : retroactiveDebt ? currentDate : undefined} onChange={event => { setDate(event.target.value); resetHistory(); }} /></label>
    {debt && parcelled && <label className="installment-toggle"><input name="retroactive" type="checkbox" checked={retroactive} onChange={event => { setRetroactive(event.target.checked); resetHistory(); }} />Dívida retroativa</label>}
    {retroactiveCredit && date >= creditToday && <small>Informe uma data de compra anterior a hoje.</small>}
    {(retroactiveDebt || retroactiveCredit) && <>
      <fieldset className="retroactive-installments">
        <legend>{retroactiveCredit ? "Quais parcelas já foram pagas?" : "As parcelas dos meses anteriores estão pagas?"}</legend>
        <label className="installment-toggle"><input type="radio" name="payment_history" value="previous-months" checked={paymentHistory === "previous-months"} onChange={event => setPaymentHistory(event.target.value)} required />Sim, até o mês anterior</label>
        <label className="installment-toggle"><input type="radio" name="payment_history" value="none" checked={paymentHistory === "none"} onChange={event => setPaymentHistory(event.target.value)} />Não, nenhuma foi paga</label>
        <label className="installment-toggle"><input type="radio" name="payment_history" value="custom" checked={paymentHistory === "custom"} onChange={event => setPaymentHistory(event.target.value)} />Informar a quantidade exata</label>
        {paymentHistory === "custom" && <label>Parcelas já pagas<input name="paid_installments" type="number" min="0" max={retroactiveCredit && !showInstallments ? 1 : count} step="1" value={paidInstallments} onChange={event => setPaidInstallments(event.target.value)} required /></label>}
        <small>A confirmação automática não inclui o mês atual. O cadastro não movimenta o caixa.</small>
      </fieldset>
      {retroactiveDebt && date > currentDate && <small>Para registrar uma dívida retroativa, informe um primeiro vencimento até hoje.</small>}
      {preview && <div className="installment-box" aria-live="polite">
        <div><span>{preview.paid_installments} pagas · {installmentCount - preview.paid_installments} pendentes</span><strong>Saldo em aberto: {money(preview.remaining_amount)}</strong></div>
        <div><span>Já pago: {money(Math.round((preview.total_amount - preview.remaining_amount) * 100) / 100)}</span>
          <strong>{preview.next_due_date ? `${preview.next_due_date.split("-").reverse().join("/")}${preview.status === "overdue" ? " · Vencida" : " · Próximo vencimento"}` : "Quitada · Sem próximo vencimento"}</strong></div>
      </div>}
    </>}
    <label>Observações<textarea name="notes" /></label>
    <div className="form-actions"><button type="button" onClick={onCancel} disabled={saving}>Cancelar</button><button className="primary" disabled={saving || (retroactiveDebt && !preview) || creditRetroactiveInvalid || (credit && !creditOptions.cards.length)}>{saving ? "Salvando…" : "Salvar lançamento"}</button></div>
  </form>;
}
