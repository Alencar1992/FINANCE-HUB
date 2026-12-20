import { useEffect, useState } from "react";
import { Bike, ChevronRight, PiggyBank } from "lucide-react";
import { money, summarizeCashflow } from "../../lib/finance";
import { fetchReserve } from "../reserve/reserve-service";
import { RESERVE_PAGE, reserveTotals } from "../reserve/reserve-rules";
import { fetchDeliveryDays } from "../deliveries/delivery-service";
import { deliveryPeriod, localDeliveryDate, summarizeDeliveries } from "../deliveries/delivery-diary";

const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });
const periodDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
});

export function LiquidShortcuts({ ownerId, onNavigate, reserveName }) {
  const [values, setValues] = useState({});
  useEffect(() => {
    let active = true;
    const month = deliveryPeriod("month", localDeliveryDate());
    Promise.allSettled([fetchReserve(ownerId), fetchDeliveryDays(ownerId, month)])
      .then(([reserve, delivery]) => {
        if (!active) return;
        setValues({
          reserve: reserve.status === "fulfilled"
            ? reserveTotals(reserve.value.investments, reserve.value.contributions, reserve.value.withdrawals).total : null,
          delivery: delivery.status === "fulfilled" ? summarizeDeliveries(delivery.value ?? []).net : null,
        });
      });
    return () => { active = false; };
  }, [ownerId]);

  return <div className="liquid-shortcuts">
    {[
      { key: "reserve", page: RESERVE_PAGE, label: reserveName, fallback: "Ver reserva", Icon: PiggyBank },
      { key: "delivery", page: "Entregas", fallback: "Ver diário do mês", Icon: Bike },
    ].map(({ key, page, label = page, fallback, Icon }) => (
      <button type="button" key={key} onClick={() => onNavigate(page)}>
        <Icon aria-hidden="true" />
        <span>{label}</span>
        <strong>{values[key] == null ? fallback : money(values[key])}</strong>
        <ChevronRight className="liquid-shortcut-arrow" aria-hidden="true" />
      </button>
    ))}
  </div>;
}

export function CashFlowChart({ transactions }) {
  const [months, setMonths] = useState(6);
  const [year, month] = periodDate.format(new Date()).split("-").map(Number);
  const bins = Array.from({ length: months }, (_, index) => {
    const date = new Date(Date.UTC(year, month - months + index, 1));
    return { key: date.toISOString().slice(0, 7), label: monthLabel.format(date).replace(".", ""), rows: [] };
  });
  const byMonth = new Map(bins.map(bin => [bin.key, bin.rows]));
  for (const row of transactions) {
    byMonth.get(row.effectiveMonth || row.rawDate?.slice(0, 7))?.push({ ...row, status: row.rawStatus });
  }
  const groups = bins.map(bin => ({ ...bin, ...summarizeCashflow(bin.rows) }));
  const maximum = Math.max(1, ...groups.flatMap(({ income, expense }) => [income, expense]));

  return <section className="panel liquid-cash-flow" aria-labelledby="liquid-cash-title">
    <div className="panel-title">
      <h2 id="liquid-cash-title">Fluxo de caixa</h2>
      <select aria-label="Período do fluxo de caixa" value={months} onChange={event => setMonths(Number(event.target.value))}>
        <option value={6}>6 meses</option>
        <option value={3}>3 meses</option>
      </select>
    </div>
    <div className="liquid-chart" style={{ "--columns": months }}>
      {groups.map(({ key, label, income, expense }) => (
        <div className="liquid-chart-group" key={key} role="img" aria-label={label + ": entradas " + money(income) + ", saídas " + money(expense)} title={money(income) + " em entradas • " + money(expense) + " em saídas"}>
          <div className="liquid-chart-bars" aria-hidden="true">
            <i style={{ height: Math.max(0, income) / maximum * 100 + "%" }} />
            <i style={{ height: Math.max(0, expense) / maximum * 100 + "%" }} />
          </div>
          <span aria-hidden="true">{label}</span>
        </div>
      ))}
    </div>
    <div className="liquid-chart-legend"><span>Entradas</span><span>Saídas</span></div>
  </section>;
}
