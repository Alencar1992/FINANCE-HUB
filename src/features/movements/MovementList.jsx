import { useState } from "react";
import {
  MoreHorizontal,
  PackageOpen,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { money } from "../../lib/finance";

function EmptyState({ text }) {
  return (
    <div className="module-empty">
      <PackageOpen />
      <strong>{text}</strong>
    </div>
  );
}

export function MovementList({
  rows,
  onEdit,
  onSettle,
  canSettle,
  title,
  description,
  initialFilter = "all",
}) {
  const [filter, setFilter] = useState(initialFilter);
  const shown = rows.filter((row) => filter === "all" || row.type === filter);

  return (
    <div className="page-panel">
      {title && <div className="page-head"><div><h2>{title}</h2><p>{description}</p></div></div>}
      <div className="filters">
        <button
          aria-pressed={filter === "all"}
          className={filter === "all" ? "selected" : ""}
          onClick={() => setFilter("all")}
        >
          Todas
        </button>
        <button
          aria-pressed={filter === "in"}
          className={filter === "in" ? "selected" : ""}
          onClick={() => setFilter("in")}
        >
          Receitas
        </button>
        <button
          aria-pressed={filter === "out"}
          className={filter === "out" ? "selected" : ""}
          onClick={() => setFilter("out")}
        >
          Despesas
        </button>
      </div>
      <div className="table movement-list">
        {shown.map((row) => (
          <div className="tr" key={row.id}>
            <i className={row.type === "in" ? "txicon in" : "txicon out"}>
              {row.type === "in" ? <TrendingUp /> : <TrendingDown />}
            </i>
            <div>
              <strong>{row.name}</strong>
              <span>{row.cat}</span>
            </div>
            <span className="movement-date">{row.date}</span>
            <span>{row.status}</span>
            <b className={row.type === "in" ? "pos" : "neg"}>
              {row.type === "in" ? "+ " : "- "}
              {money(row.value)}
            </b>
            {onEdit ? (
              <div className="movement-row-actions">
                {onSettle && canSettle?.(row) && <button type="button" className="central-quick-settle"
                  onClick={() => onSettle(row)}>{row.type === "in" ? "Receber" : "Pagar"}</button>}
                <button type="button"
                aria-label={
                  row.editable === false
                    ? "Gerenciado pelo módulo de origem"
                    : "Editar movimentação"
                }
                disabled={row.editable === false}
                onClick={() => onEdit(row)}
                title={
                  row.editable === false
                    ? "Edite no módulo de origem"
                    : "Editar movimentação"
                }
              >
                <MoreHorizontal />
                </button>
              </div>
            ) : null}
          </div>
        ))}
        {!shown.length ? (
          <EmptyState text="Nenhuma movimentação neste filtro." />
        ) : null}
      </div>
    </div>
  );
}
