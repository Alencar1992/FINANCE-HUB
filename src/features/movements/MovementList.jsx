import { useState } from "react";
import {
  MoreHorizontal,
  PackageOpen,
  Plus,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { money } from "../../lib/finance";

function EmptyState({ text }) {
  return (
    <div className="module-empty">
      <PackageOpen />
      <strong>{text}</strong>
      <span>Use o botão de cadastro para começar.</span>
    </div>
  );
}

export function MovementList({
  rows,
  open,
  onEdit,
  debtFilters = false,
  showFilters = true,
  showOrigin = debtFilters,
  title = "Movimentações",
  description = "Acompanhe todas as entradas e saídas.",
  emptyText = "Nenhuma movimentação neste filtro.",
}) {
  const [filter, setFilter] = useState("all");
  const shown = !showFilters || filter === "all" ? rows : rows.filter(row => (debtFilters ? (row.obligationDirection ?? row.type) : row.type) === filter);
  const filters = [["all", "Todas"], ["in", "Receitas"], ["out", "Despesas"], ...(debtFilters ? [["receivable", "Me devem"], ["payable", "Eu devo"]] : [])];

  return (
    <div className="page-panel">
      <div className="page-head">
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        {open ? (
          <button className="primary" onClick={open}>
            <Plus />
            Novo lançamento
          </button>
        ) : null}
      </div>
      {showFilters && <div className="filters">
        {filters.map(([value, label]) => <button key={value} aria-pressed={filter === value} className={filter === value ? "selected" : ""} onClick={() => setFilter(value)}>{label}</button>)}
      </div>}
      <div className="table">
        {shown.map((row) => (
          <div className="tr" key={row.id}>
            <i className={row.type === "in" ? "txicon in" : "txicon out"}>
              {row.type === "in" ? <TrendingUp /> : <TrendingDown />}
            </i>
            <div>
              <strong>{row.name}</strong>
              <span>{row.cat}</span>
              {showOrigin && row.sourceLabel && row.sourceLabel !== row.cat && <span>{row.sourceLabel}</span>}
            </div>
            <span>{row.date}</span>
            <span>{row.status}</span>
            <b className={row.type === "in" ? "pos" : "neg"}>
              {row.type === "in" ? "+ " : "- "}
              {money(row.value)}
            </b>
            {onEdit ? (
              <button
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
            ) : null}
          </div>
        ))}
        {!shown.length ? (
          <EmptyState text={emptyText} />
        ) : null}
      </div>
    </div>
  );
}
