import { TrendingDown, TrendingUp } from "lucide-react";
import { money } from "../../lib/finance";
import "./financial-summary.css";

export function FinancialSummary({ cashflow, onOpenReports }) {
  const { income, expense, balance } = cashflow;
  const scale = Math.max(income, expense, 0);
  const flows = [
    { key: "income", label: "Receitas", value: income, Icon: TrendingUp },
    { key: "expense", label: "Despesas", value: expense, Icon: TrendingDown },
  ];

  return <section className="panel categories financial-summary" aria-labelledby="financial-summary-title">
    <div className="panel-title">
      <h2 id="financial-summary-title">Resumo financeiro</h2>
      <button type="button" onClick={onOpenReports}>Relatório</button>
    </div>
    <div className="summary-flows">
      {flows.map(({ key, label, value, Icon }) => <div className="summary-flow" data-flow={key} key={key}>
        <div className="summary-flow-head">
          <span><Icon aria-hidden="true" />{label}</span>
          <strong>{money(value)}</strong>
        </div>
        <div className="summary-track" aria-hidden="true">
          <span data-testid={`${key}-bar`} style={{ width: `${scale ? Math.max(0, value) / scale * 100 : 0}%` }} />
        </div>
      </div>)}
      <div className="summary-balance">
        <span>Saldo</span>
        <strong>{money(balance)}</strong>
      </div>
    </div>
  </section>;
}
