import { Download } from "lucide-react";
import { MovementList } from "../movements/MovementList";
import { downloadBlob } from "../../lib/download";
import { money } from "../../lib/finance";

function csvCell(value, quote = true) {
  const text = String(value ?? "");
  return quote || /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function ReportsModule({ tx }) {
  const inc = tx
      .filter((x) => x.type === "in")
      .reduce((a, x) => a + x.value, 0),
    out = tx.filter((x) => x.type === "out").reduce((a, x) => a + x.value, 0);
  function csv() {
    const body = [
      "Nome,Categoria,Data,Tipo,Valor",
      ...tx.map(({ name, cat, date, type, value }) =>
        [csvCell(name), csvCell(cat), csvCell(date), csvCell(type, false), csvCell(value, false)].join(","),
      ),
    ].join("\n");
    downloadBlob(new Blob([body], { type: "text/csv;charset=utf-8" }), "finance-hub.csv");
  }
  return (
    <div className="page-panel">
      <div className="page-head">
        <div>
          <h2>Relatórios</h2>
          <p>Resumo baseado nas movimentações reais.</p>
        </div>
        <button className="primary" onClick={csv} disabled={!tx.length}>
          <Download />
          Exportar CSV
        </button>
      </div>
      <div className="report-grid">
        <div>
          <span>Receitas</span>
          <strong className="pos">{money(inc)}</strong>
        </div>
        <div>
          <span>Despesas</span>
          <strong className="neg">{money(out)}</strong>
        </div>
        <div>
          <span>Resultado</span>
          <strong>{money(inc - out)}</strong>
        </div>
        <div>
          <span>Lançamentos</span>
          <strong>{tx.length}</strong>
        </div>
      </div>
      <MovementList
        rows={tx}
        title="Detalhamento"
        description="Consulte as movimentações incluídas neste resumo."
      />
    </div>
  );
}
