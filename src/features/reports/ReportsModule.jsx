import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { MovementList } from "../movements/MovementList";
import { downloadBlob } from "../../lib/download";
import { money } from "../../lib/finance";
import { buildReportRows, filterReportRows, reportCsv, reportDirections, reportOrigins, summarizeReport } from "./report-rules";
import { fetchReportSources } from "./report-service";
import "./reports.css";

const defaults = { start: "", end: "", state: "", source: "" };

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
  const periodActive = Boolean(filters.start || filters.end);
  function download() {
    downloadBlob(new Blob(["\uFEFF", reportCsv(rows)], { type: "text/csv;charset=utf-8" }), "finance-hub-pendencias.csv");
  }

  return <section className="page-panel report-workspace">
    <div className="page-head">
      <div><h2>Relatórios</h2><p>Acompanhe o que você deve e o que ainda tem a receber.</p></div>
      <button className="primary" onClick={download} disabled={!rows.length}><Download aria-hidden="true" />Exportar CSV</button>
    </div>
    {!current ? <p role="status">Carregando relatório…</p> : current.error ? <div role="alert">
      <p>Não foi possível carregar o relatório completo.</p>
      <button type="button" onClick={() => setRevision(value => value + 1)}>Tentar novamente</button>
    </div> : <>
      <div className="report-filters" aria-label="Filtros do relatório">
        <label>Vencimento inicial<input type="date" value={filters.start} onChange={event => update("start")(event.target.value)} /></label>
        <label>Vencimento final<input type="date" value={filters.end} onChange={event => update("end")(event.target.value)} /></label>
        <ReportSelect label="Tipo" options={reportDirections} value={filters.state} onChange={update("state")} />
        <ReportSelect label="Origem" options={reportOrigins} value={filters.source} onChange={update("source")} />
        <button type="button" onClick={() => setFilters(defaults)}>Limpar filtros</button>
      </div>
      <p className="report-note">O período usa o próximo vencimento ou a data de referência do compromisso. Dívidas e cartões parcelados exibem o saldo restante, não apenas a próxima parcela.</p>
      {periodActive && <p className="report-note">Compromissos sem vencimento ou data de referência ficam fora do período selecionado.</p>}
      {badPeriod ? <p role="alert">A data final não pode ser anterior à inicial.</p> : <>
        <section className="report-grid" aria-label="Resumo do relatório">
          <div><span>A pagar</span><strong>{money(totals.payable)}</strong></div>
          <div><span>A receber</span><strong>{money(totals.receivable)}</strong></div>
          <div><span>Pendências no recorte</span><strong>{totals.count}</strong></div>
        </section>
        <MovementList rows={rows} title="Pendências em aberto" description="Os totais e o CSV seguem os mesmos filtros desta lista." emptyText="Nenhuma pendência neste filtro." showFilters={false} showOrigin />
      </>}
    </>}
  </section>;
}
