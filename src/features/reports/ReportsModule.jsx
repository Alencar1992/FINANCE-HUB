import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { MovementList } from "../movements/MovementList";
import { downloadBlob } from "../../lib/download";
import { money } from "../../lib/finance";
import { buildReportRows, filterReportRows, reportCsv, reportOrigins, reportStates, summarizeReport } from "./report-rules";
import { fetchReportSources } from "./report-service";
import "./reports.css";

const defaults = { start: "", end: "", type: "", state: "", source: "" };
const types = { in: "Entradas", out: "Saídas" };

function ReportSelect({ label, options, value, onChange }) {
  return <label>{label}<select value={value} onChange={event => onChange(event.target.value)}>
    <option value="">Todos</option>
    {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
  </select></label>;
}

export function ReportsModule({ ownerId }) {
  const [filters, setFilters] = useState(defaults);
  const [report, setReport] = useState(null);
  const [revision, setRevision] = useState(0);
  const badPeriod = Boolean(filters.start && filters.end && filters.end < filters.start);
  const current = report?.ownerId === ownerId && report.revision === revision ? report : null;
  const update = key => value => setFilters(previous => ({ ...previous, [key]: value }));

  useEffect(() => {
    let active = true;
    fetchReportSources(ownerId).then(data => {
      if (active) setReport({ ownerId, revision, rows: buildReportRows(data) });
    }).catch(() => {
      if (active) setReport({ ownerId, revision, error: true });
    });
    return () => { active = false; };
  }, [ownerId, revision]);

  const rows = useMemo(() => current?.rows && !badPeriod ? filterReportRows(current.rows, filters) : [], [current, badPeriod, filters]);
  const totals = useMemo(() => summarizeReport(rows), [rows]);
  const missingDates = current?.rows?.filter(item => item.state === "undated").length ?? 0;
  const periodActive = Boolean(filters.start || filters.end);
  const showDates = filters.state !== "undated";
  function download() {
    downloadBlob(new Blob(["\uFEFF", reportCsv(rows)], { type: "text/csv;charset=utf-8" }), "finance-hub.csv");
  }

  return <section className="page-panel report-workspace">
    <div className="page-head">
      <div><h2>Relatórios</h2><p>Separe o que foi realizado dos compromissos em aberto.</p></div>
      <button className="primary" onClick={download} disabled={!rows.length}><Download aria-hidden="true" />Exportar CSV</button>
    </div>
    {!current ? <p role="status">Carregando relatório…</p> : current.error ? <div role="alert">
      <p>Não foi possível carregar o relatório completo.</p>
      <button type="button" onClick={() => setRevision(value => value + 1)}>Tentar novamente</button>
    </div> : <>
      <div className="report-filters" aria-label="Filtros do relatório">
        <label>Data inicial<input type="date" value={filters.start} onChange={event => update("start")(event.target.value)} disabled={!showDates} /></label>
        <label>Data final<input type="date" value={filters.end} onChange={event => update("end")(event.target.value)} disabled={!showDates} /></label>
        <ReportSelect label="Tipo" options={types} value={filters.type} onChange={update("type")} />
        <ReportSelect label="Status" options={reportStates} value={filters.state} onChange={value => setFilters(previous => value === "undated" ? { ...previous, start: "", end: "", state: value } : { ...previous, state: value })} />
        <ReportSelect label="Origem" options={reportOrigins} value={filters.source} onChange={update("source")} />
        <button type="button" onClick={() => setFilters(defaults)}>Limpar filtros</button>
      </div>
      <p className="report-note">O período usa a data da baixa no realizado e a data de referência ou o próximo vencimento nos compromissos. O saldo das dívidas em aberto é o saldo restante, não uma projeção mensal de parcelas.</p>
      {missingDates > 0 && <p className="report-note">{missingDates} {missingDates === 1 ? "registro sem data de baixa" : "registros sem data de baixa"}. Eles ficam fora do realizado. Para vê-los sem recorte de datas, selecione <strong>Sem data de baixa</strong>.</p>}
      {periodActive && <p className="report-note">Registros sem data de referência também ficam fora do recorte de datas.</p>}
      {badPeriod ? <p role="alert">A data final não pode ser anterior à inicial.</p> : <>
        <section className="report-grid" aria-label="Resumo do relatório">
          <div><span>Receitas realizadas</span><strong>{money(totals.income)}</strong></div>
          <div><span>Despesas realizadas</span><strong>{money(totals.expense)}</strong></div>
          <div><span>Resultado realizado</span><strong>{money(totals.balance)}</strong></div>
          <div><span>Lançamentos no recorte</span><strong>{totals.count}</strong></div>
          <div><span>Pendente</span><strong>{money(totals.pending)}</strong></div>
          <div><span>A receber</span><strong>{money(totals.receivable)}</strong></div>
          <div><span>A pagar</span><strong>{money(totals.payable)}</strong></div>
          <div><span>Sem data de baixa</span><strong>{money(totals.undated)}</strong></div>
        </section>
        <MovementList rows={rows} title="Detalhamento" description="Os totais e o CSV seguem os mesmos filtros desta lista." showFilters={false} showOrigin />
      </>}
    </>}
  </section>;
}
