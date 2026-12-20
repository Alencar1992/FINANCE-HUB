import React, { useEffect, useState } from "react";
import { Pencil, Plus, X } from "lucide-react";
import { formatBRLInput, money } from "../../lib/finance";
import { MoneyInput } from "../../components/MoneyInput";
import { deliveryPeriod, localDeliveryDate, previewDelivery, summarizeDeliveries, validDeliveryDate, validateDelivery } from "./delivery-diary";
import { fetchDeliveryDays, fetchDeliveryPlatforms, saveDeliveryDay, saveDeliveryPlatform } from "./delivery-service";
import "./delivery-diary.css";

const dateLabel = (value) => value.split("-").reverse().join("/");
const quantity = (value) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);
const movement = (value, unit) => value === null ? "Indisponível" : `${quantity(value)} ${unit}`;
const currency = (value) => value === null ? "Indisponível" : money(value);
const missingFuel = (summary) => summary.days > 0 && summary.fuel === null;

function DeliverySummary({ days }) {
  const total = summarizeDeliveries(days);
  return <section className="page-panel delivery-panel" aria-label="Resumo do período">
    <h3>Resumo do período</h3>
    <dl className="delivery-metrics">
      <div><dt>Dias trabalhados</dt><dd>{total.days}</dd></div>
      <div><dt>Ganhos brutos</dt><dd>{money(total.gross)}</dd></div>
      <div><dt>Distância de trabalho</dt><dd>{movement(total.distance, "km")}</dd></div>
      <div><dt>Litros estimados</dt><dd>{movement(total.liters, "L")}</dd></div>
      <div><dt>Combustível estimado</dt><dd>{currency(total.fuel)}</dd></div>
      <div><dt>Líquido estimado após combustível</dt><dd>{currency(total.net)}</dd></div>
    </dl>
    {missingFuel(total) && <p>Estimativa incompleta: informe o rendimento e o preço por litro nos dias que ainda não têm esses dados.</p>}
  </section>;
}

function DeliveryEditor({ day, anchor, platforms, saving, onCancel, onSave, error }) {
  const title = day ? "Editar dia de trabalho" : "Novo dia de trabalho";
  const [items, setItems] = useState(() => (day?.delivery_earnings?.map((item, key) => ({
    key, platform_id: item.platform_id, gross: formatBRLInput(item.gross_amount),
  })) ?? [{ key: 0, platform_id: "", gross: "" }]));
  const [nextKey, setNextKey] = useState(items.length);
  const [validation, setValidation] = useState("");
  const [distance, setDistance] = useState(String(day?.distance_km ?? "").replace(".", ","));
  const [efficiency, setEfficiency] = useState(day ? String(day.efficiency_km_l ?? "").replace(".", ",") : "27,9");
  const [price, setPrice] = useState(day ? formatBRLInput(day.fuel_price) : "5,89");
  const [priceEdited, setPriceEdited] = useState(false);
  const effectivePrice = day && !priceEdited ? day.fuel_price : price;
  const preview = previewDelivery({ distance, efficiency, price: effectivePrice, earnings: items });
  const preciseHistoricalPrice = day && !priceEdited && effectivePrice != null && Math.abs(Number(effectivePrice) * 100 - Math.round(Number(effectivePrice) * 100)) > 1e-8;
  const previousIds = new Set(day?.delivery_earnings.map((item) => item.platform_id));
  const available = platforms.filter((platform) => platform.active || previousIds.has(platform.id));
  const changeItem = (key, patch) => setItems((rows) => rows.map((row) => row.key === key ? { ...row, ...patch } : row));

  function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    let value;
    try {
      value = validateDelivery({
        date: fields.get("date"), distance, efficiency,
        price: effectivePrice, earnings: items,
      });
      setValidation("");
    } catch (issue) {
      setValidation(issue.message);
      return;
    }
    onSave(value);
  }

  return <form className="page-panel delivery-panel delivery-editor" aria-label={title} onSubmit={submit}>
    <h3>{title}</h3>
    <p>Informe a distância do dia apenas uma vez, mesmo trabalhando em vários apps.</p>
    <fieldset className="delivery-fields" disabled={saving}>
      <label>Data de trabalho<input name="date" type="date" required defaultValue={day?.work_date ?? anchor} /></label>
      <label>Quilometragem do dia (km)<input name="distance" inputMode="decimal" required value={distance} onChange={event => setDistance(event.target.value)} /></label>
      <label>Rendimento (km/L), opcional<input name="efficiency" inputMode="decimal" value={efficiency} onChange={event => setEfficiency(event.target.value)} /></label>
      <label>Preço por litro (R$), opcional<MoneyInput name="price" value={price} onValueChange={value => { setPrice(value); setPriceEdited(true); }} /></label>
      {preciseHistoricalPrice && <p>Preço original usado no cálculo: R$ {Number(effectivePrice).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}/L.</p>}
    </fieldset>
    <fieldset className="delivery-editor-earnings" disabled={saving}>
      <legend>Ganhos por plataforma</legend>
      {items.map((item, index) => <div className="delivery-earning-fields" key={item.key}>
        <label>Plataforma {index + 1}
          <select value={item.platform_id} onChange={(event) => changeItem(item.key, { platform_id: event.target.value })} required>
            <option value="">Selecione</option>
            {available.map((platform) => <option key={platform.id} value={platform.id}
              disabled={items.some((row) => row.key !== item.key && row.platform_id === platform.id)}>
              {platform.name}{platform.active ? "" : " (arquivada)"}
            </option>)}
          </select>
        </label>
        <label>Ganho bruto {index + 1} (R$)
          <MoneyInput value={item.gross} onValueChange={value => changeItem(item.key, { gross: value })} required />
        </label>
        <button type="button" className="delivery-secondary delivery-icon-button" aria-label={`Remover ganho ${index + 1}`}
          disabled={items.length === 1} onClick={() => setItems((rows) => rows.filter((row) => row.key !== item.key))}>
          <X aria-hidden="true" />
        </button>
      </div>)}
      <button type="button" className="delivery-secondary" disabled={items.length >= Math.min(100, available.length)}
        onClick={() => { setItems((rows) => [...rows, { key: nextKey, platform_id: "", gross: "" }]); setNextKey(nextKey + 1); }}>
        <Plus aria-hidden="true" />Adicionar outro app
      </button>
    </fieldset>
    <section aria-label="Estimativa do dia" className="delivery-panel">
      <h4>Estimativa do dia</h4>
      <dl className="delivery-metrics" aria-live="polite">
        <div><dt>Bruto total</dt><dd>{currency(preview.gross)}</dd></div>
        <div><dt>Litros estimados</dt><dd>{movement(preview.liters, "L")}</dd></div>
        <div><dt>Combustível estimado</dt><dd>{currency(preview.fuel)}</dd></div>
        <div><dt>Líquido após combustível</dt><dd>{currency(preview.net)}</dd></div>
      </dl>
      {preview.net === null && <p>Preencha os dados válidos do dia para calcular o ganho líquido.</p>}
    </section>
    {(validation || error) && <p role="alert" className="delivery-error">{validation || error}</p>}
    <div className="delivery-actions">
      <button className="delivery-secondary" type="button" disabled={saving} onClick={onCancel}>Cancelar</button>
      <button className="primary" type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar dia"}</button>
    </div>
  </form>;
}

function PlatformManager({ platforms, saving, onSave, error }) {
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState("");
  const [validation, setValidation] = useState("");
  const reset = () => { setEditing(null); setName(""); setValidation(""); };

  async function submit(event) {
    event.preventDefault();
    const value = name.trim().replace(/\s+/g, " ");
    if ([...value].length < 2 || [...value].length > 80) {
      setValidation("Informe um nome de plataforma entre 2 e 80 caracteres.");
      return;
    }
    setValidation("");
    if (await onSave(editing, { name: value })) reset();
  }

  return <section className="page-panel delivery-panel" aria-label="Plataformas de entrega">
    <h3>Plataformas de entrega</h3>
    <p>Arquivar uma plataforma impede seu uso em novos dias e mantém os ganhos já registrados.</p>
    <form className="delivery-platform-form" onSubmit={submit}>
      <label>{editing ? "Novo nome da plataforma" : "Nome da plataforma"}
        <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} disabled={saving} />
      </label>
      {editing && <button type="button" className="delivery-secondary" onClick={reset} disabled={saving}>Cancelar</button>}
      <button className="primary" disabled={saving}>{editing ? "Salvar nome" : "Cadastrar plataforma"}</button>
    </form>
    {(validation || error) && <p role="alert" className="delivery-error">{validation || error}</p>}
    {platforms.length > 0 && <ul className="delivery-platforms">
      {platforms.map((platform) => <li key={platform.id}>
        <span><strong>{platform.name}</strong><small>{platform.active ? "Ativa" : "Arquivada"}</small></span>
        <button className="delivery-secondary" type="button" aria-label={`Renomear ${platform.name}`} disabled={saving}
          onClick={() => { setEditing(platform.id); setName(platform.name); setValidation(""); }}>Renomear</button>
        <button className="delivery-secondary" type="button" disabled={saving}
          aria-label={`${platform.active ? "Arquivar" : "Reativar"} ${platform.name}`}
          onClick={() => onSave(platform.id, { active: !platform.active })}>
          {platform.active ? "Arquivar" : "Reativar"}
        </button>
      </li>)}
    </ul>}
  </section>;
}

export function DeliveryDiary({ ownerId, notify, initialDate = localDeliveryDate() }) {
  const [mode, setMode] = useState("week");
  const [anchor, setAnchor] = useState(initialDate);
  const [state, setState] = useState(null);
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState(null);
  const [savingDay, setSavingDay] = useState(false);
  const [savingPlatform, setSavingPlatform] = useState(false);
  const [dayError, setDayError] = useState("");
  const [platformError, setPlatformError] = useState("");
  const [platforms, setPlatforms] = useState(null);
  const [platformReload, setPlatformReload] = useState(0);
  const [platformReadError, setPlatformReadError] = useState(false);
  const range = deliveryPeriod(mode, anchor);
  const { start, end } = range;
  const key = `${ownerId}:${start}:${end}:${reload}`;

  useEffect(() => {
    let active = true;
    fetchDeliveryPlatforms(ownerId).then((data) => {
      if (active) { setPlatforms(data); setPlatformReadError(false); }
    }).catch(() => { if (active) setPlatformReadError(true); });
    return () => { active = false; };
  }, [ownerId, platformReload]);

  useEffect(() => {
    let active = true;
    fetchDeliveryDays(ownerId, { start, end })
      .then((data) => { if (active) setState({ key, data }); })
      .catch(() => { if (active) setState({ key, error: true }); });
    return () => { active = false; };
  }, [ownerId, start, end, key]);

  const current = state?.key === key ? state : null;
  const platformNames = new Map(platforms?.map((platform) => [platform.id, platform.name]));
  const openEditor = (day) => { setDayError(""); setEditor({ day }); };

  async function saveDay(values) {
    setSavingDay(true);
    setDayError("");
    try {
      await saveDeliveryDay(editor.day, values);
      dispatchEvent(new Event("finance-data-changed"));
      if (values.date < start || values.date > end) setAnchor(values.date);
      setReload((version) => version + 1);
      setEditor(null);
      notify?.("Dia de trabalho salvo.");
    } catch (error) {
      const messages = {
        "23505": "Já existe um registro para essa data. Edite o dia existente.",
        "40001": "O registro foi alterado em outra sessão. Cancele a edição e reabra o dia para ver as mudanças.",
        "22023": "Confira se todas as plataformas selecionadas continuam disponíveis.",
        P0002: "O registro não está mais disponível. Cancele a edição e atualize o período.",
      };
      if (error.code === "40001" || error.code === "P0002") setReload((version) => version + 1);
      if (error.code === "22023") setPlatformReload((version) => version + 1);
      setDayError(messages[error.code] || "Não foi possível confirmar a gravação. Confira se o registro já aparece no diário antes de tentar novamente.");
    } finally {
      setSavingDay(false);
    }
  }

  async function savePlatform(id, values) {
    setSavingPlatform(true);
    setPlatformError("");
    try {
      const saved = await saveDeliveryPlatform(ownerId, id, values);
      setPlatforms((rows) => (id ? rows.map((row) => row.id === saved.id ? saved : row) : [...rows, saved])
        .sort((left, right) => left.name.localeCompare(right.name, "pt-BR")));
      notify?.("Plataforma atualizada.");
      return true;
    } catch (error) {
      setPlatformError(error.code === "23505" ? "Já existe uma plataforma com esse nome." : "Não foi possível salvar a plataforma.");
      return false;
    } finally {
      setSavingPlatform(false);
    }
  }

  return <div className="delivery-workspace">
    <div className="page-head delivery-heading">
      <div><h2>Diário de entregas</h2><p>Registre dias trabalhados e acompanhe seus ganhos. As estimativas não alteram o saldo principal.</p></div>
      <button className="primary" type="button" disabled={Boolean(editor) || platformReadError || !platforms?.some((platform) => platform.active)}
        onClick={() => openEditor(null)}><Plus aria-hidden="true" />Registrar dia</button>
    </div>
    <section className="page-panel delivery-panel" aria-label="Filtrar diário de entregas">
      <div className="delivery-filters">
        <label>Período<select value={mode} disabled={Boolean(editor)} onChange={(event) => setMode(event.target.value)}>
          <option value="week">Semana (segunda a domingo)</option><option value="month">Mês</option>
        </select></label>
        <label>Data de referência<input type="date" disabled={Boolean(editor)} value={anchor}
          onChange={(event) => { if (validDeliveryDate(event.target.value)) setAnchor(event.target.value); }} /></label>
      </div>
      <p>{dateLabel(start)} a {dateLabel(end)}</p>
    </section>
    {editor && <DeliveryEditor day={editor.day} anchor={anchor} platforms={platforms ?? []}
      saving={savingDay} error={dayError} onCancel={() => setEditor(null)} onSave={saveDay} />}
    {!current && <p role="status">Carregando diário…</p>}
    {current?.error && <div className="page-panel delivery-panel">
      <p role="alert">Não foi possível carregar o diário para o período.</p>
      <button type="button" className="delivery-secondary" onClick={() => setReload((v) => v + 1)}>Recarregar diário</button>
    </div>}
    {current?.data && <>
      <DeliverySummary days={current.data} />
      <section className="page-panel delivery-panel" aria-label="Dias registrados">
        <h3>Dias registrados</h3>
        {current.data.length === 0 ? <p>Nenhum dia de trabalho registrado neste período.</p> :
          <ul className="delivery-days">
            {current.data.map((day) => {
              const total = summarizeDeliveries([day]);
              return <li key={day.id}>
                <div className="delivery-day-head">
                  <div><strong>{dateLabel(day.work_date)}</strong><p>{movement(total.distance, "km")} · {money(total.gross)} brutos</p></div>
                  <button className="delivery-secondary" type="button" disabled={Boolean(editor) || !platforms || platformReadError}
                    aria-label={`Editar dia ${dateLabel(day.work_date)}`} onClick={() => openEditor(day)}><Pencil aria-hidden="true" />Editar</button>
                </div>
                <ul className="delivery-breakdown">{day.delivery_earnings.map((item) =>
                  <li key={item.platform_id}>{platformNames.get(item.platform_id) || "Plataforma"}: <strong>{money(item.gross_amount)}</strong></li>)}</ul>
                <p>{missingFuel(total) ? "Estimativa de combustível incompleta." :
                  `${movement(total.liters, "L")} estimados · ${money(total.fuel)} de combustível · ${money(total.net)} líquidos estimados`}</p>
              </li>;
            })}
          </ul>}
      </section>
    </>}
    {platformReadError ? <div className="page-panel delivery-panel">
      <p role="alert">Não foi possível carregar as plataformas.</p>
      <button type="button" className="delivery-secondary" onClick={() => setPlatformReload((v) => v + 1)}>Recarregar plataformas</button>
    </div> : platforms && <PlatformManager platforms={platforms} saving={savingPlatform || Boolean(editor)}
      onSave={savePlatform} error={platformError} />}
  </div>;
}
