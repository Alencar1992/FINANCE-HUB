import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

const maxHolidays = 60;
const formatDate = date => date.split("-").reverse().join("/");

async function fetchPreview(dates) {
  const { data, error } = await supabase.rpc("salary_fifth_business_day", { p_extra_holidays: dates });
  if (error) throw error;
  return data;
}

export function SalaryPaymentSchedule({ settings, onChange, loadPreview = fetchPreview }) {
  const { salary_day: fixedDay, salary_on_fifth_business_day: enabled, salary_extra_holidays: holidays } = settings;
  const [holiday, setHoliday] = useState("");
  const [preview, setPreview] = useState(null);
  const [retry, setRetry] = useState(0);
  const current = preview?.holidays === holidays && preview.retry === retry ? preview : null;

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    async function load() {
      try {
        const date = await loadPreview(holidays);
        if (active) setPreview({ holidays, retry, date });
      } catch {
        if (active) setPreview({ holidays, retry, error: true });
      }
    }
    load();
    return () => { active = false; };
  }, [enabled, holidays, loadPreview, retry]);

  return <>
    <label className="salary-apply">
      <input type="checkbox" checked={enabled} onChange={e => {
        setPreview(null);
        onChange("salary_on_fifth_business_day", e.target.checked);
      }} />
      Pagar no 5º dia útil
    </label>
    {!enabled ? <label>Dia do pagamento
      <input type="number" min="1" max="31" value={fixedDay}
        onChange={e => onChange("salary_day", e.target.value)} required />
    </label> : <>
      <div className="salary-preview" role="status">
        <span>Data calculada para este mês</span>
        {current?.error ? <span>Não foi possível calcular a data.</span>
          : !current ? <span>Calculando…</span>
          : current.date ? <strong>{formatDate(current.date)}</strong>
          : <span>O mês não tem cinco dias úteis com os feriados informados.</span>}
        <small>Sábado conta. Domingos, feriados nacionais fixos e datas extras cadastradas ficam de fora.</small>
      </div>
      {current?.error && <button type="button" onClick={() => setRetry(value => value + 1)}>Tentar calcular novamente</button>}
      <details>
        <summary>Feriados locais ou móveis</summary>
        <p>Adicione as datas que precisam ser descontadas no seu calendário.</p>
        <label>Data do feriado extra
          <input type="date" value={holiday} onChange={e => setHoliday(e.target.value)} />
        </label>
        <button type="button" disabled={!holiday || holidays.includes(holiday) || holidays.length >= maxHolidays}
          onClick={() => {
            onChange("salary_extra_holidays", [...holidays, holiday].sort());
            setHoliday("");
          }}>Adicionar feriado</button>
        {holidays.length > 0 && <ul>{holidays.map(date => <li key={date}>
          {formatDate(date)}{" "}
          <button type="button" aria-label={`Remover ${formatDate(date)}`}
            onClick={() => onChange("salary_extra_holidays", holidays.filter(day => day !== date))}>
            Remover
          </button>
        </li>)}</ul>}
      </details>
    </>}
  </>;
}
