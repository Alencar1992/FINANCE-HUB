import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { isRealizedMovement, money, summarizeCashflow } from "../../lib/finance";
import { MovementList } from "../movements/MovementList";
import { fetchObligations } from "../movements/movements-service";
import { isOpenObligation } from "../movements/obligation-utils";

const pendingStatuses = new Set(["pending", "overdue", "Pendente", "Vencido"]);
const closedStatuses = new Set(["cancelled", "deleted", "Cancelado"]);

function csvCell(value) {
  const content = String(value ?? "");
  const safe = typeof value === "string" && /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(content)
    ? "'" + content : content;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function buildMovementsCsv(rows) {
  return [
    "Nome,Categoria,Data,Tipo,Valor,Status",
    ...rows.map(row => [row.name, row.cat, row.effectiveDate || row.date, row.type, row.value, row.status].map(csvCell).join(",")),
  ].join("\n");
}

export function ReportsModule({ tx, ownerId, obligations }) {
  const [month, setMonth] = useState("");
  const [status, setStatus] = useState("all");
  const [obligationResult, setObligationResult] = useState(null);
  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    fetchObligations(ownerId, "direction,status,remaining_amount,paid_installments,installments,next_due_date").then(({ data, error }) => {
      if (active) setObligationResult(error ? { error: true } : { data: data ?? [] });
    }, () => { if (active) setObligationResult({ error: true }); });
    return () => { active = false; };
  }, [ownerId]);

  const inMonth = date => !month || String(date ?? "").startsWith(month);
  const rows = tx.filter(row => !closedStatuses.has(row.rawStatus ?? row.status)
    && inMonth(row.effectiveDate || row.rawDate));
  const realized = rows.filter(isRealizedMovement);
  const pending = rows.filter(row => pendingStatuses.has(row.rawStatus ?? row.status));
  const cash = summarizeCashflow(realized);
  const expected = summarizeCashflow(pending);
  const commitments = obligations ?? obligationResult?.data;
  const open = commitments?.filter(item => isOpenObligation(item) && inMonth(item.next_due_date));
  const remaining = direction => open?.filter(item => item.direction === direction)
    .reduce((total, item) => total + Math.round(Number(item.remaining_amount) * 100), 0) / 100;
  const details = status === "realized" ? realized : status === "pending" ? pending : rows;
  function exportCsv() {
    const url = URL.createObjectURL(new Blob([buildMovementsCsv(details)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "finance-hub.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  const value = amount => commitments ? money(amount) : obligationResult?.error ? "Indisponível" : "—";
  const summary = [
    ["Receitas realizadas", money(cash.income)],
    ["Despesas realizadas", money(cash.expense)],
    ["Resultado realizado", money(cash.balance)],
    ["Entradas pendentes", money(expected.income)],
    ["Saídas pendentes", money(expected.expense)],
    ["A receber · saldo em aberto", value(remaining("receivable"))],
    ["A pagar · saldo em aberto", value(remaining("payable"))],
  ];

  return <section className="page-panel">
    <div className="page-head">
      <div><h2>Relatórios</h2><p>Veja o que já foi realizado e o que continua em aberto.</p></div>
      <button className="primary" onClick={exportCsv} disabled={!details.length}><Download />Exportar CSV</button>
    </div>
    <div className="inline-form report-filters">
      <label>Mês (opcional)<input type="month" value={month} onChange={event => setMonth(event.target.value)} /></label>
      <label>Status do detalhamento<select value={status} onChange={event => setStatus(event.target.value)}>
        <option value="all">Todos</option><option value="realized">Realizados</option><option value="pending">Pendentes</option>
      </select></label>
    </div>
    <div className="report-grid">
      {summary.map(([label, amount]) => <div key={label}><span>{label}</span><strong>{amount}</strong></div>)}
    </div>
    <p>Compromissos são mostrados à parte e não entram no resultado de caixa. Se houver mês selecionado, o próximo vencimento define quais compromissos entram no resumo.</p>
    {obligationResult?.error && <p role="status">Não foi possível carregar os compromissos. Os valores de caixa continuam disponíveis.</p>}
    <MovementList rows={details} title="Detalhamento" description="A exportação reúne as movimentações do mês e status selecionados, sem somar compromissos ao caixa." />
  </section>;
}
