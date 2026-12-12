import { expect, test } from "vitest";
import { deliveryPeriod, summarizeDeliveries, validateDelivery } from "../src/features/deliveries/delivery-diary";

const day = {
  distance_km: 110,
  efficiency_km_l: 27.5,
  fuel_price: 6,
  delivery_earnings: [{ gross_amount: 100 }, { gross_amount: 50 }],
};

test("conta a quilometragem uma vez em um dia com duas plataformas", () => {
  expect(summarizeDeliveries([day])).toEqual({ days: 1, distance: 110, gross: 150, liters: 4, fuel: 24, net: 126 });
});

test("preço ausente mantém litros disponíveis, mas o combustível e o líquido ficam desconhecidos", () => {
  expect(summarizeDeliveries([day, { ...day, fuel_price: null }])).toEqual({
    days: 2, distance: 220, gross: 300, liters: 8, fuel: null, net: null,
  });
});

test("rendimento ausente ou zero não produz divisão nem estimativa", () => {
  expect(summarizeDeliveries([{ ...day, efficiency_km_l: null }]).liters).toBeNull();
  expect(summarizeDeliveries([{ ...day, efficiency_km_l: 0 }]).net).toBeNull();
});

test("o total soma os custos já arredondados de cada dia", () => {
  const fractional = { ...day, distance_km: 1, efficiency_km_l: 16, fuel_price: 3.96, delivery_earnings: [{ gross_amount: 10.15 }] };
  expect(summarizeDeliveries([fractional, fractional])).toEqual({
    days: 2, distance: 2, gross: 20.3, liters: 0.125, fuel: 0.5, net: 19.8,
  });
});

test("seleciona semana de segunda a domingo atravessando o ano", () => {
  expect(deliveryPeriod("week", "2027-01-01")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
  expect(deliveryPeriod("week", "2027-01-03")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
});

test("seleciona o mês civil incluindo 29 de fevereiro no ano bissexto", () => {
  expect(deliveryPeriod("month", "2028-02-12")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
});

const form = { date: "2026-12-12", distance: "110", efficiency: "27,5", price: "", earnings: [
  { platform_id: "alpha", gross: "100,80" }, { platform_id: "beta", gross: "0" },
] };

test("aceita vírgula decimal e mantém combustível opcional como nulo", () => {
  expect(validateDelivery(form)).toEqual({ date: "2026-12-12", distance: 110, efficiency: 27.5, price: null, earnings: [
    { platform_id: "alpha", gross_amount: 100.8 }, { platform_id: "beta", gross_amount: 0 },
  ] });
});

test.each([
  { distance: "-1" }, { distance: "110km" }, { efficiency: "0" }, { price: "0" },
  { price: "12,12345" }, { date: "2026-02-29" }, { earnings: [] },
  { earnings: [{ platform_id: "alpha", gross: "-10" }] },
  { earnings: [{ platform_id: "alpha", gross: "1" }, { platform_id: "alpha", gross: "2" }] },
])("rejeita entrada inválida %o", (change) => {
  expect(() => validateDelivery({ ...form, ...change })).toThrow();
});
