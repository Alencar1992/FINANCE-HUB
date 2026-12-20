import { useState } from "react";
import { MoreHorizontal, PackageOpen, Plus, TrendingDown, TrendingUp } from "lucide-react";
import { money, normalizeText } from "../../lib/finance";
import "./movement-list.css";

const allFilters = [
  ["all", "Todas"], ["in", "Receitas"], ["out", "Despesas"],
  ["card_purchase", "Cartão de crédito"], ["receivable", "Me devem"],
  ["payable", "Eu devo"], ["subscription_charge", "Assinaturas"],
];

const situations = [
  ["all", "Todas"], ["open", "Em aberto"], ["paid", "Pagos ou recebidos"], ["cancelled", "Cancelados"],
];

const pageSize = 50;
const detailedDate = iso => iso?.split("-").reverse().join("/");

function matchesSituation(row, situation) {
  if (situation === "all") return true;
  if (situation === "open") return ["pending", "open", "overdue"].includes(row.rawStatus);
  if (situation === "paid") return ["paid", "received"].includes(row.rawStatus);
  return row.rawStatus === situation;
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
  loading = false,
  errors = [],
  onReload,
}) {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [month, setMonth] = useState("");
  const [situation, setSituation] = useState("all");
  const [limit, setLimit] = useState(pageSize);
  const controls = showFilters && debtFilters;
  const filterOptions = debtFilters ? allFilters : allFilters.slice(0, 3);
  const searchKey = normalizeText(search);
  const filteredRows = !showFilters ? rows : rows.filter(row => {
    const type = debtFilters ? row.obligationDirection ?? row.type : row.type;
    if (filter !== "all" && filter !== type && filter !== row.sourceType) return false;
    if (!controls) return true;
    return matchesSituation(row, situation) && (!month || row.rawDate?.startsWith(month)) &&
      (!searchKey || [row.name, row.cat, row.sourceLabel, row.responsible, row.cardName]
        .some(value => normalizeText(value).includes(searchKey)));
  });
  const shown = controls ? [...filteredRows].sort((a, b) =>
    (b.rawDate ?? "").localeCompare(a.rawDate ?? "") || a.id.localeCompare(b.id)).slice(0, limit) : filteredRows;

  function change(setter, value) {
    setter(value);
    setLimit(pageSize);
  }

  return (
    <div className={controls ? "page-panel movement-list" : "page-panel"}>
      <div className="page-head">
        <div>
          <h2>{controls ? "Lançamentos" : title}</h2>
          {!controls && <p>{description}</p>}
        </div>
        {open && <button type="button" className="primary" onClick={open}><Plus />Novo lançamento</button>}
      </div>
      {showFilters && <div className="filters" role="group" aria-label="Tipo de lançamento">
        {filterOptions.map(([value, label]) => <button type="button" key={value} aria-pressed={filter === value}
          className={filter === value ? "selected" : ""} onClick={() => change(setFilter, value)}>{label}</button>)}
      </div>}
      {controls && <>
        <div className="movement-list-controls">
          <label>Buscar lançamento<input type="search" value={search}
            onChange={event => change(setSearch, event.target.value)} placeholder="Descrição, categoria ou cartão" /></label>
          <label>Mês<input type="month" value={month} onChange={event => change(setMonth, event.target.value)} /></label>
          <label>Situação<select value={situation} onChange={event => change(setSituation, event.target.value)}>
            {situations.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          {(search || month || situation !== "all" || filter !== "all") && <button type="button" onClick={() => {
            setSearch(""); setMonth(""); setSituation("all"); setFilter("all"); setLimit(pageSize);
          }}>Limpar busca e filtros</button>}
        </div>
        {errors.length > 0 && <div className="movement-list-notice" role="alert">
          <span>Falha ao carregar {errors.join(", ")}. Confira os lançamentos disponíveis abaixo.</span>
          <button type="button" onClick={onReload} disabled={loading}>Recarregar</button>
        </div>}
        <p className="movement-list-count" role="status">
          {loading ? "Carregando lançamentos…" : `${filteredRows.length} de ${rows.length} lançamentos`}
        </p>
      </>}
      <div className="table">
        {shown.map((row) => (
          <div className="tr" key={row.id}>
            <i className={row.type === "in" ? "txicon in" : "txicon out"} aria-hidden="true">
              {row.type === "in" ? <TrendingUp /> : <TrendingDown />}
            </i>
            <div className="movement-row-name">
              <strong>{row.name}</strong>
              <span>{row.cat}</span>
              {showOrigin && row.sourceLabel && row.sourceLabel !== row.cat && <span>{row.sourceLabel}</span>}
              {controls && row.responsible && <span>Responsável: {row.responsible}</span>}
            </div>
            {controls ? <div className="movement-row-date">
              <span>{row.rawDate ? detailedDate(row.rawDate) : row.date}</span>
              {row.invoiceDate && (row.purchaseDate || row.rawStatus === "open") &&
                <span>Fatura: {detailedDate(row.invoiceDate)}</span>}
            </div> : <span>{row.date}</span>}
            <span className="movement-row-status">{row.status}</span>
            <b className={`movement-row-amount ${row.type === "in" ? "pos" : "neg"}`}>
              {row.type === "in" ? "+ " : "- "}{money(row.value)}
              {controls && row.sourceType === "card_purchase" && row.installments > 1 && row.totalValue != null &&
                <small>Total {money(row.totalValue)}</small>}
            </b>
            {onEdit && <button type="button" className="movement-row-edit"
              aria-label={row.editable === false ? "Gerenciado pelo módulo de origem" : "Editar movimentação"}
              disabled={row.editable === false} onClick={() => onEdit(row)}
              title={row.editable === false ? "Edite no módulo de origem" : `Editar ${row.name}`}>
              <MoreHorizontal aria-hidden="true" />
            </button>}
          </div>
        ))}
        {!loading && !shown.length && <div className="module-empty">
          <PackageOpen aria-hidden="true" /><strong>{emptyText}</strong>
        </div>}
      </div>
      {shown.length < filteredRows.length &&
        <button className="movement-list-more" type="button" onClick={() => setLimit(value => value + pageSize)}>Mostrar mais lançamentos</button>}
    </div>
  );
}
