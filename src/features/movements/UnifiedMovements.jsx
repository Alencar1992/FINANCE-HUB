import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { money, parseBRNumber } from "../../lib/finance";
import { MovementList } from "./MovementList";
import { DebtorGroup } from "./DebtorGroup";
import { currentObligationAmount, groupObligations } from "./obligation-utils";
import {
  fetchLinkedMovements,
  fetchObligationContacts,
  fetchMovementSource,
  removeFinancialMovement,
  settleObligationInstallment,
  settleOwnTransaction,
  updateFinancialMovement,
} from "./movements-service";
import {
  buildMovementPayload,
  mapLinkedMovements,
  movementValue,
} from "./movement-utils";

function Modal({ title, close, children }) {
  return (
    <div className="modal-bg" onMouseDown={close}>
      <div className="modal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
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

const views = [["all", "Todas as origens"], ["own", "Minhas movimentações"], ["receivable", "A receber"], ["payable", "A pagar"]];

export function UnifiedMovements({ owner, baseRows, open, notify, refresh, ask,
  initialView = "all", initialFilter = "all" }) {
  const [view, setView] = useState(initialView);
  const [linked, setLinked] = useState(null);
  const [linkedError, setLinkedError] = useState(false);
  const [contacts, setContacts] = useState([]);
  const [showOpenOnly, setShowOpenOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const settling = useRef(false);
  const [editing, setEditing] = useState(null);
  const [editValue, setEditValue] = useState("");
  const [saving, setSaving] = useState(false);

  const loadLinked = useCallback(async () => {
    try {
      const [obligations, purchases, charges] = await fetchLinkedMovements(owner.id);
      setLinkedError(Boolean(obligations.error || purchases.error || charges.error));
      setLinked(previous => ({
        obligations: obligations.error ? previous?.obligations ?? null : obligations.data ?? [],
        purchases: purchases.error ? previous?.purchases ?? [] : purchases.data ?? [],
        charges: charges.error ? previous?.charges ?? [] : charges.data ?? [],
      }));
    } catch {
      setLinkedError(true);
    }
  }, [notify, owner.id]);

  useEffect(() => {
    loadLinked();
    const refreshLinked = () => loadLinked();
    window.addEventListener("finance-data-changed", refreshLinked);
    return () => window.removeEventListener("finance-data-changed", refreshLinked);
  }, [loadLinked]);

  useEffect(() => {
    if (view !== "receivable") return;
    let active = true;
    fetchObligationContacts(owner.id).then(({ data, error }) => {
      if (active && !error) setContacts(data ?? []);
    }, () => {});
    return () => { active = false; };
  }, [owner.id, view]);

  async function settle(obligation) {
    if (settling.current) return;
    settling.current = true;
    setBusy(true);
    const receiving = obligation.direction === "receivable";
    const label = receiving ? "Registrar recebimento" : "Registrar pagamento";
    const amount = currentObligationAmount(obligation);
    try {
      const ok = await ask({
        kind: "confirm", title: label, confirmLabel: label,
        message: `Confirma a baixa de ${money(amount)} referente a “${obligation.description}”?`,
      });
      if (!ok) return;
      const { data, error } = await settleObligationInstallment(owner.id, obligation.id, obligation.paid_installments ?? 0, amount);
      if (error) throw error;
      if (data?.status === "managed_at_source") {
        notify("Registre a baixa na função personalizada de origem.");
        return;
      }
      if (data?.status === "stale") {
        notify("Esta parcela mudou. A lista será atualizada; confira antes de tentar novamente.");
        await loadLinked();
        return;
      }
      if (data?.status !== "settled") throw new Error("Baixa não confirmada.");
      window.dispatchEvent(new Event("finance-data-changed"));
      notify(receiving ? "Recebimento registrado." : "Pagamento registrado.");
    } catch {
      notify("Não foi possível confirmar a baixa. Atualize a lista e confira o estado da parcela.");
      await loadLinked();
    } finally {
      settling.current = false;
      setBusy(false);
    }
  }

  function canSettleOwn(row) {
    return row.source === "transaction" && !row.isInstallment && !row.isRecurring
      && ["pending", "overdue"].includes(row.rawStatus);
  }

  async function settleOwn(row) {
    if (settling.current) return;
    settling.current = true;
    setBusy(true);
    const receiving = row.type === "in";
    const label = receiving ? "Registrar recebimento" : "Registrar pagamento";
    try {
      if (!await ask({ kind: "confirm", title: label, confirmLabel: label,
        message: `Confirma a baixa de ${money(row.value)} referente a “${row.name}”?` })) return;
      const { data, error } = await settleOwnTransaction(owner.id, row);
      if (error) throw error;
      if (data?.status === "managed_at_source") {
        notify("Registre a baixa na função personalizada de origem.");
        return;
      }
      if (data?.status === "stale") {
        notify("O lançamento mudou. Confira os dados atualizados antes de registrar a baixa.");
        window.dispatchEvent(new Event("finance-data-changed"));
        return;
      }
      if (data?.status !== "settled") throw new Error("Baixa não confirmada.");
      window.dispatchEvent(new Event("finance-data-changed"));
      notify(receiving ? "Recebimento registrado." : "Pagamento registrado.");
    } catch {
      notify("Não foi possível confirmar a baixa. Confira o status antes de tentar novamente.");
    } finally {
      settling.current = false;
      setBusy(false);
    }
  }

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
    setEditValue(
      movementValue(sourceType, data).toFixed(2).replace(".", ","),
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
      setEditing(null);
      await Promise.all([refresh(), loadLinked()]);
      window.dispatchEvent(new Event("finance-data-changed"));
      notify("Movimentação e módulo de origem atualizados.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (saving) return;
    setSaving(true);
    try {
      const { data, error } = await removeFinancialMovement(
        owner.id,
        editing.sourceType,
        editing.id,
      );
      if (error) {
        notify("Não foi possível remover esta movimentação com segurança.");
        return;
      }
      setEditing(null);
      await Promise.all([refresh(), loadLinked()]);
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
  const isObligation = editing?.sourceType === "obligation";
  const isCard = editing?.sourceType === "card_purchase";
  const isStreaming = editing?.sourceType === "subscription_charge";

  const obligationView = view === "receivable" || view === "payable";
  const groups = obligationView && linked?.obligations
    ? groupObligations(linked.obligations.filter(item => item.direction === view), contacts)
    : [];
  const displayedGroups = showOpenOnly ? groups.filter(group => group.total > 0) : groups;
  const rows = view === "all" && linked
    ? [...baseRows, ...mapLinkedMovements(linked.obligations ?? [], linked.purchases, linked.charges)]
    : baseRows;

  return (
    <>
      <section className="page-panel central-finance">
        <div className="page-head">
          <div><h2>Central Financeira</h2><p>Registre e acompanhe seu dinheiro em um só lugar.</p></div>
          <button type="button" className="primary" onClick={() => open(obligationView ? view : undefined)}><Plus />Novo lançamento</button>
        </div>
        <div className="filters central-views" role="group" aria-label="Visões da Central Financeira">
          {views.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} className={view === key ? "selected" : ""} onClick={() => setView(key)}>{label}</button>
          ))}
        </div>
        {linkedError && <p role="alert">Dados vinculados indisponíveis. <button type="button" onClick={loadLinked}>Tentar novamente</button></p>}
        {obligationView && <>
          <div className="central-obligation-summary">
            {linked?.obligations && <strong>Saldo em aberto: {money(groups.reduce((sum, group) => sum + group.total, 0))}</strong>}
            <label><input type="checkbox" checked={showOpenOnly} onChange={event => setShowOpenOnly(event.target.checked)} /> Só pessoas com saldo em aberto</label>
          </div>
          {!linked && !linkedError && <p role="status">Carregando compromissos…</p>}
          {linked?.obligations && displayedGroups.length === 0 && <p className="module-empty">Nenhum compromisso nesta visão.</p>}
          <div className="debt-grid grouped">
            {displayedGroups.map(group => (
              <DebtorGroup key={view + group.key} group={group} isRecv={view === "receivable"} settle={settle} busy={busy}
                notify={notify} onEdit={item => beginEdit({ sourceType: "obligation", sourceId: item.id, sourceLabel: view === "receivable" ? "A receber" : "A pagar" })} />
            ))}
          </div>
        </>}
      </section>
      {!obligationView && <MovementList rows={rows} onEdit={beginEdit} initialFilter={initialFilter}
        onSettle={ask ? settleOwn : undefined} canSettle={row => !busy && canSettleOwn(row)} />}
      {editing && (
        <Modal
          title="Editar movimentação"
          close={() => !saving && setEditing(null)}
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
            {(isObligation || isCard || isStreaming) && (
              <label>
                {isObligation
                  ? "Pessoa ou empresa"
                  : isCard
                    ? "Responsável pela compra"
                    : "Participante"}
                <input
                  name="counterparty"
                  defaultValue={
                    isObligation
                      ? editing.counterparty_name
                      : isCard
                        ? editing.purchased_by
                        : editing.participant_name
                  }
                  required
                />
              </label>
            )}
            {(isObligation || isStreaming) && (
              <label>
                WhatsApp
                <input
                  name="phone"
                  defaultValue={editing.phone || ""}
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
                <input
                  value={editValue}
                  onChange={(event) => setEditValue(event.target.value)}
                  inputMode="decimal"
                  required
                />
              </label>
              <label>
                {isStreaming ? "Vencimento" : "Data / primeiro vencimento"}
                <input
                  name="date"
                  type="date"
                  defaultValue={
                    isTransaction
                      ? editing.transaction_date
                      : isObligation
                        ? editing.next_due_date
                        : isCard
                          ? editing.first_due_date
                          : editing.due_date
                  }
                  required
                />
              </label>
            </div>
            {(isTransaction || isObligation || isCard) && (
              <label>
                Quantidade de parcelas
                <input
                  name="installments"
                  type="number"
                  min="1"
                  max="120"
                  defaultValue={
                    isTransaction
                      ? editing.installment_count
                      : isObligation
                        ? editing.installments
                        : editing.installment_count
                  }
                />
                <small>O valor mensal será recalculado automaticamente.</small>
              </label>
            )}
            {isTransaction && (
              <label>
                Tipo financeiro
                <select name="direction" defaultValue={editing.transaction_type}>
                  <option value="income">Receita / entrada</option>
                  <option value="expense">Despesa / saída</option>
                </select>
              </label>
            )}
            {isObligation && (
              <label>
                Tipo financeiro
                <select name="direction" defaultValue={editing.direction}>
                  <option value="receivable">Valor a receber</option>
                  <option value="payable">Valor a pagar</option>
                </select>
              </label>
            )}
            <label>
              Status
              <select name="status" defaultValue={editing.status}>
                {isTransaction ? (
                  <>
                    <option value="pending">Pendente</option>
                    <option value="received">Recebido</option>
                    <option value="paid">Pago</option>
                    <option value="overdue">Vencido</option>
                    <option value="cancelled">Cancelado</option>
                  </>
                ) : isObligation ? (
                  <>
                    <option value="open">Em aberto</option>
                    <option value="paid">Quitado</option>
                    <option value="overdue">Vencido</option>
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
            {isTransaction && (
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
                onClick={() => setEditing(null)}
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
