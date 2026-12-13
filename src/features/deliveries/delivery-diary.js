import { parseBRNumber, roundMoney } from "../../lib/finance";

const isoDay = (date) => date.toISOString().slice(0, 10);
const toDate = (day) => new Date(`${day}T00:00:00Z`);
const dateIsValid = (day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !day.startsWith("0000") &&
  !Number.isNaN(toDate(day).getTime()) && isoDay(toDate(day)) === day;

export const localDeliveryDate = (now = new Date()) =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((value, index) => String(value).padStart(index ? 2 : 4, "0")).join("-");

export function deliveryPeriod(mode, anchor) {
  const start = toDate(anchor);
  const end = toDate(anchor);
  if (mode === "week") {
    const offset = (start.getUTCDay() + 6) % 7;
    start.setUTCDate(start.getUTCDate() - offset);
    end.setUTCDate(end.getUTCDate() + 6 - offset);
  } else {
    start.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  }
  return { start: isoDay(start), end: isoDay(end) };
}

export const validDeliveryDate = dateIsValid;

function decimal(raw, label, { optional = false, positive = false, precision = 2, max, currency = false }) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed && optional) return null;
  const value = parseBRNumber(trimmed);
  const plain = new RegExp(`^\\d+(?:[,.]\\d{1,${precision}})?$`);
  const grouped = new RegExp(`^\\d{1,3}(?:\\.\\d{3})+,\\d{1,${precision}}$`);
  if (!(plain.test(trimmed) || (currency && grouped.test(trimmed))) ||
      !Number.isFinite(value) || value > max || (positive && value <= 0)) {
    throw new Error(`${label}: informe um valor válido${positive ? " maior que zero" : ""}, com até ${precision} casas decimais.`);
  }
  return value;
}

const distanceValue = value => decimal(value, "Quilometragem", { max: 99999.99 });
const efficiencyValue = value => decimal(value, "Rendimento", { optional: true, positive: true, max: 999.99 });
const priceValue = value => decimal(value, "Preço por litro", { optional: true, positive: true, precision: 4, max: 999.9999, currency: true });
const grossValue = value => decimal(value, "Ganho bruto", { max: 99999999.99, currency: true });

export function validateDelivery({ date, distance, efficiency, price, earnings }) {
  if (!dateIsValid(date)) throw new Error("Informe uma data de trabalho válida.");
  if (!earnings.length || earnings.length > 100 || earnings.some(({ platform_id }) => !platform_id)) {
    throw new Error("Selecione pelo menos uma plataforma e informe o ganho bruto de cada uma.");
  }
  if (new Set(earnings.map(({ platform_id }) => platform_id)).size !== earnings.length) {
    throw new Error("Informe o ganho de cada plataforma apenas uma vez por dia.");
  }
  return {
    date,
    distance: distanceValue(distance),
    efficiency: efficiencyValue(efficiency),
    price: priceValue(price),
    earnings: earnings.map(({ platform_id, gross }) => ({
      platform_id, gross_amount: grossValue(gross),
    })),
  };
}

export function previewDelivery({ distance, efficiency, price, earnings }) {
  const safely = (parse, value) => { try { return parse(value); } catch { return null; } };
  const km = safely(distanceValue, distance);
  const amounts = earnings.map(item => safely(grossValue, item.gross));
  const complete = amounts.length > 0 && amounts.every(amount => amount !== null);
  const summary = summarizeDeliveries([{
    distance_km: km ?? 0,
    efficiency_km_l: safely(efficiencyValue, efficiency),
    fuel_price: safely(priceValue, price),
    delivery_earnings: amounts.map(amount => ({ gross_amount: amount ?? 0 })),
  }]);
  return {
    gross: complete ? summary.gross : null,
    liters: km === null ? null : summary.liters,
    fuel: km === null ? null : summary.fuel,
    net: km === null || !complete ? null : summary.net,
  };
}

export function summarizeDeliveries(days) {
  let distance = 0, gross = 0, liters = 0, fuel = 0;
  let litersKnown = true, fuelKnown = true;
  for (const day of days) {
    const km = Number(day.distance_km);
    const efficiency = Number(day.efficiency_km_l);
    const price = Number(day.fuel_price);
    distance += km;
    gross += day.delivery_earnings.reduce((sum, item) => sum + Number(item.gross_amount), 0);
    if (!(efficiency > 0)) {
      litersKnown = fuelKnown = false;
      continue;
    }
    const dayLiters = km / efficiency;
    liters += dayLiters;
    if (price > 0) fuel += roundMoney(dayLiters * price);
    else fuelKnown = false;
  }
  return {
    days: days.length,
    distance: roundMoney(distance),
    gross: roundMoney(gross),
    liters: litersKnown ? liters : null,
    fuel: fuelKnown ? roundMoney(fuel) : null,
    net: fuelKnown ? roundMoney(gross - fuel) : null,
  };
}
