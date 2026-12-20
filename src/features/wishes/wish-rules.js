import { summarizeDeliveries } from "../deliveries/delivery-diary";

export function recentDeliveryPeriod(today) {
  const start = new Date(today + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - 29);
  return { start: start.toISOString().slice(0, 10), end: today };
}

export function deliveryPace(days) {
  const complete = days.filter(day => Number(day.efficiency_km_l) > 0 && Number(day.fuel_price) > 0);
  const { net } = summarizeDeliveries(complete);
  return { days: complete.length, net, incomplete: days.length - complete.length };
}

export function estimateWish(amount, pace) {
  if (!(amount > 0) || !pace?.days || !(pace.net > 0)) return null;
  const days = Math.ceil(amount / (pace.net / pace.days));
  return { days, weeks: amount / (pace.net * 7 / 30), months: amount / pace.net };
}
