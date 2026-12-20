import { useCallback, useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { formatBRLInput, money, parseBRNumber } from "../../lib/finance";
import { MoneyInput } from "../../components/MoneyInput";
import { DebtPersonField } from "../debts/DebtPeople";
import { MovementList } from "./MovementList";
import {
  fetchLinkedMovements,
  fetchMovementSource,
  removeFinancialMovement,
  updateFinancialMovement,
} from "./movements-service";
import {
  buildMovementPayload,
  mapLinkedMovements,
  movementValue,
} from "./movement-utils";

function Modal({ title, close, children }) {
  const titleId = useId();
  return (
    <div className="modal-bg" onMouseDown={close}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            <p>Preencha os dados abaixo.</p>
          </div>
          <button onClick={close} aria-label="Fechar editor">
            <X />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function UnifiedMovements({ owner, baseRows, baseStatus = "ready", open, notify, refresh, ask, initialObligation, close }) {
  const [linked, setLinked] = useState([[], [], []]);
  const [linkedErrors, setLinkedErrors] = useState([]);
  const [linkedLoading, setLinkedLoading] = useState(true);
  const linkedRequest = useRef(0);
  const [editing, setEditing] = useState(null);
  const [obligationDirection, setObligationDirection] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editValue, setEditValue] = useState("");
  const [saving, setSaving] = useState(false);

  const loadLinked = useCallback(async () => {
    if (initialObligation) return;
    const request = ++linkedRequest.current;
    setLinkedLoading(true);
    const results = await fetchLinkedMovements(owner.id);
    if (request !== linkedRequest.current) return;
    const labels = ["dívidas e valores a receber", "compras no crédito", "cobranças de assinaturas"];
    setLinked(current => results.map((result, index) => result.error ? current[index] : result.data || []));
    setLinkedErrors(labels.filter((_, index) => results[index].error));
    setLinkedLoading(false);
  }, [owner.id, initialObligation]);

  useEffect(() => {
    if (initialObligation) {
      setEditing({ ...initialObligation, sourceType: "obligation", sourceLabel: initialObligation.direction === "receivable" ? "Me devem" : "Eu devo" });
      setObligationDirection(initialObligation.direction);
      setEditPhone(initialObligation.phone || "");
      setEditValue(formatBRLInput(initialObligation.total_amount));
      return;
    }
    const onChange = () => loadLinked();
    loadLinked();
    window.addEventListener("finance-data-changed", onChange);
    return () => {
      linkedRequest.current++;
      window.removeEventListener("finance-data-changed", onChange);
    };
  }, [loadLinked, initialObligation]);

  function closeEditor() { setEditing(null); close?.(); }

  async function beginEdit(row) {
    const sourceType = row.sourceType || "transaction";
    const sourceId = row.sourceId || row.id;
    const { data, error } = await fetchMovementSource(
      owner.id,
      sourceType,
      sourceId,
    );
    if (error) {
      notify("Não foi possível abrir esta movimentação.");
      return;
    }
    setEditing({
      ...data,
      sourceType,
      sourceLabel: row.sourceLabel || "Movimentação manual",
    });
    setObligationDirection(sourceType === "obligation" ? data.direction : "");
    setEditPhone(data.phone || "");
    setEditValue(
      formatBRLInput(movementValue(sourceType, data)),
    );
  }

  async function saveEdit(event) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const value = parseBRNumber(editValue);
    if (!Number.isFinite(value) || value <= 0) {
      notify("Informe um valor válido.");
      return;
    }
    setSaving(true);
    try {
      const payload = buildMovementPayload(
        editing.sourceType,
        form,
        value,
        editing,
      );
      const responsibleId = form.get("responsible_id");
      if (responsibleId === "other") return notify("Adicione o novo responsável à lista antes de salvar.");
      if (responsibleId) payload.responsible_id = responsibleId;
      if (editing.sourceType === "card_purchase") payload.purchased_by = editing.purchased_by;
      const { error } = await updateFinancialMovement(
        owner.id,
        editing.sourceType,
        editing.id,
        payload,
      );
      if (error) {
        notify(
          `Não foi possível atualizar: ${error.message || "verifique os dados"}.`,
        );
        return;
      }
      closeEditor();
      await refresh();
      window.dispatchEvent(new Event("finance-data-changed"));
      notify("Movimentação e módulo de origem atualizados.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (saving) return;
    if (editing.sourceType === "card_purchase" && editing.subscription_id) {
      notify("Use o status Cancelado para manter o histórico desta compra mensal.");
      return;
    }
    setSaving(true);
    try {
      if (ask && !await ask({ kind: "confirm", tone: "danger", title: "Excluir movimento?", message: "A remoção também pode atualizar lançamentos vinculados. Confirme para continuar.", confirmLabel: "Excluir movimento" })) return;
      const { data, error } = await removeFinancialMovement(
        owner.id,
        editing.sourceType,
        editing.id,
      );
      if (error) {
        notify("Não foi possível remover esta movimentação com segurança.");
        return;
      }
      closeEditor();
      await refresh();
      window.dispatchEvent(new Event("finance-data-changed"));
      notify(
        data?.status === "already_removed"
          ? "A movimentação já estava removida."
          : "Movimentação e vínculos removidos com segurança.",
      );
    } finally {
      setSaving(false);
    }
  }

  const sourceLabel = editing?.sourceLabel || "Movimentação manual";
  const isTransaction = editing?.sourceType === "transaction";
  const isDebitCard = isTransaction && Boolean(editing.debit_card_id);
  const isObligation = editing?.sourceType === "obligation";
  const isRetroactive = isObligation && editing.due_day_anchor != null;
  const hasRetroactivePayments = isRetroactive && editing.paid_installments > 0;
  const isSettledRetroactive = isRetroactive && editing.paid_installments === editing.installments;
  const isCard = editing?.sourceType === "card_purchase";
  const isStreaming = editing?.sourceType === "subscription_charge";

  return (
    <>
      {!initialObligation && <MovementList
        rows={[...baseRows, ...mapLinkedMovements(...linked)]}
        open={open}
        onEdit={beginEdit}
        debtFilters
        loading={linkedLoading || baseStatus === "loading"}
        errors={baseStatus === "error" ? ["receitas e despesas", ...linkedErrors] : linkedErrors}
        onReload={() => Promise.all([refresh(), loadLinked()])}
      />}
      {editing && (
        <Modal
          title="Editar movimentação"
          close={() => !saving && closeEditor()}
        >
          <form
            className="form movement-unified-editor"
            onSubmit={saveEdit}
          >
            <div className="movement-source-badge">
              <span>Origem do lançamento</span>
              <strong>{sourceLabel}</strong>
              <small>
                As alterações serão refletidas automaticamente na tela de
                origem.
              </small>
            </div>
            {isTransaction && (
              <>
                <label>
                  Descrição
                  <input name="name" defaultValue={editing.name} required />
                </label>
                <label>
                  Categoria
                  <input
                    name="category"
                    defaultValue={editing.category}
                    required
                  />
                </label>
              </>
            )}
            {(isObligation || isStreaming) && (
              <label>
                {isObligation
                  ? obligationDirection === "payable" ? "Credor" : "Nome do devedor"
                  : "Participante"}
                <input
                  name="counterparty"
                  readOnly={isObligation && obligationDirection === "receivable" && Boolean(editing.responsible_id)}
                  defaultValue={
                    isObligation
                      ? editing.counterparty_name
                      : editing.participant_name
                  }
                  required
                />
              </label>
            )}
            {(isObligation || isCard) && <DebtPersonField initialId={editing.responsible_id ?? null} legacyName={isCard ? editing.purchased_by : editing.direction === "receivable" ? editing.counterparty_name : null} required={Boolean(editing.responsible_id)} onSelect={isObligation && obligationDirection === "receivable" ? () => setEditPhone("") : undefined} />}
            {(isObligation || isStreaming) && (
              <label>
                WhatsApp
                <input
                  name="phone"
                  value={editPhone}
                  onChange={event => setEditPhone(event.target.value)}
                  inputMode="tel"
                  placeholder="5511999999999"
                />
              </label>
            )}
            {(isObligation || isCard) && (
              <label>
                Descrição
                <input
                  name="description"
                  defaultValue={editing.description}
                  required
                />
              </label>
            )}
            {isObligation && (
              <label>
                Categoria
                <input
                  name="category"
                  defaultValue={editing.category || "Outros"}
                  required
                />
              </label>
            )}
            <div className="fields">
              <label>
                Valor total
                <MoneyInput
                  value={editValue}
                  onValueChange={setEditValue}
                  readOnly={hasRetroactivePayments}
                  required
                />
              </label>
              <label>
                {isObligation ? "Próximo vencimento" : isStreaming ? "Vencimento" : isCard ? "Vencimento da parcela" : "Data"}
                <input
                  name="date"
                  type="date"
                  readOnly={isSettledRetroactive}
                  defaultValue={
                    isTransaction
                      ? editing.transaction_date
                      : isObligation
                        ? editing.next_due_date ?? ""
                        : isCard
                          ? editing.first_due_date
                          : editing.due_date
                  }
                  required={!isSettledRetroactive}
                />
              </label>
            </div>
            {((isTransaction && !isDebitCard) || isObligation || isCard) && (
              <label>
                Quantidade de parcelas
                <input
                  name="installments"
                  type="number"
                  min={isRetroactive ? 2 : 1}
                  max="120"
                  readOnly={hasRetroactivePayments}
                  defaultValue={
                    isTransaction
                      ? editing.installment_count
                      : isObligation
                        ? editing.installments
                        : editing.installment_count
                  }
                />
                <small>{hasRetroactivePayments ? "O valor total e a quantidade de parcelas ficam protegidos após registrar pagamentos." : "O valor mensal será recalculado automaticamente."}</small>
              </label>
            )}
            {isTransaction && !isDebitCard && (
              <label>
                Tipo financeiro
                <select name="direction" defaultValue={editing.transaction_type}>
                  <option value="income">Receita / entrada</option>
                  <option value="expense">Despesa / saída</option>
                </select>
              </label>
            )}
            {isDebitCard && <input type="hidden" name="direction" value="expense" />}
            {isObligation && (
              <label>
                Tipo financeiro
                <select name="direction" value={obligationDirection} onChange={event => { setObligationDirection(event.target.value); setEditPhone(""); }}>
                  <option value="receivable">Valor a receber</option>
                  <option value="payable">Valor a pagar</option>
                </select>
              </label>
            )}
            <label>
              Status
              <select name="status" defaultValue={editing.status}>
                {isDebitCard ? <>
                  <option value="paid">Pago</option>
                  <option value="cancelled">Cancelado</option>
                </> : isTransaction ? (
                  <>
                    <option value="pending">Pendente</option>
                    <option value="received">Recebido</option>
                    <option value="paid">Pago</option>
                    <option value="overdue">Vencido</option>
                    <option value="cancelled">Cancelado</option>
                  </>
                ) : isObligation ? (
                  <>
                    {!isSettledRetroactive && <option value="open">Em aberto</option>}
                    {(!isRetroactive || isSettledRetroactive) && <option value="paid">Quitado</option>}
                    {!isSettledRetroactive && <option value="overdue">Vencido</option>}
                    <option value="cancelled">Cancelado</option>
                  </>
                ) : isCard ? (
                  <>
                    <option value="open">Em aberto</option>
                    <option value="paid">Pago</option>
                    <option value="cancelled">Cancelado</option>
                  </>
                ) : (
                  <>
                    <option value="pending">Pendente</option>
                    <option value="paid">Pago</option>
                    <option value="overdue">Atrasado</option>
                    <option value="cancelled">Cancelado</option>
                  </>
                )}
              </select>
            </label>
            {isTransaction && !isDebitCard && (
              <>
                <label className="installment-toggle">
                  <input
                    name="recurring"
                    type="checkbox"
                    defaultChecked={editing.is_recurring}
                  />
                  Movimentação recorrente mensal
                </label>
                <label>
                  Dia do vencimento mensal
                  <input
                    name="recurrence_day"
                    type="number"
                    min="1"
                    max="31"
                    defaultValue={
                      editing.recurrence_day ||
                      new Date(`${editing.transaction_date}T12:00`).getDate()
                    }
                  />
                </label>
              </>
            )}
            {(isTransaction || isObligation) && (
              <label>
                Observações
                <textarea name="notes" defaultValue={editing.notes || ""} />
              </label>
            )}
            <div className="movement-editor-actions">
              <button
                type="button"
                className="danger-text"
                disabled={saving}
                onClick={remove}
              >
                Excluir
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={closeEditor}
              >
                Cancelar
              </button>
              <button className="primary" disabled={saving}>
                {saving ? "Salvando…" : "Salvar alterações"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
