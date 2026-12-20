import { expect, it } from "vitest";
import { deliveryPace, estimateWish, recentDeliveryPeriod } from "../src/features/wishes/wish-rules";
import { reserveTotals } from "../src/features/reserve/reserve-rules";

it("usa a mesma apuração de combustível de Entregas e mostra a estimativa pelos últimos 30 dias", () => {
  const day = { distance_km: 60, efficiency_km_l: 30, fuel_price: 6, delivery_earnings: [{ gross_amount: 112 }] };
  const pace = deliveryPace([day, { ...day, fuel_price: null }, { ...day }]);
  expect(recentDeliveryPeriod("2026-12-20")).toEqual({ start: "2026-11-21", end: "2026-12-20" });
  expect(pace).toEqual({ days: 2, net: 200, incomplete: 1 });
  expect(estimateWish(200, pace)).toMatchObject({ days: 2, months: 1 });
  expect(estimateWish(200, { days: 2, net: -1 })).toBeNull();
});

it("desconta a compra da reserva e considera a reposição como novo aporte, uma vez", () => {
  const withdrawals = [{ purchase_amount: 80, reserve_repayment_id: "repayment" }];
  expect(reserveTotals([], [{ amount: 200 }], withdrawals).total).toBe(120);
  expect(reserveTotals([], [{ amount: 200 }, { amount: 80 }], withdrawals).total).toBe(200);
});
