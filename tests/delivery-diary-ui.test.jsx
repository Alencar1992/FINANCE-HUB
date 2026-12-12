import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { DeliveryDiary } from "../src/features/deliveries/DeliveryDiary";
import { fetchDeliveryDays, fetchDeliveryPlatforms, saveDeliveryDay, saveDeliveryPlatform } from "../src/features/deliveries/delivery-service";

vi.mock("../src/features/deliveries/delivery-service");

const platforms = [{ id: "alpha", name: "App Alfa", active: true }, { id: "beta", name: "App Beta", active: true }];
const recordedDay = {
  id: "day", revision: "r01", work_date: "2026-12-12", distance_km: 110, efficiency_km_l: 27.5, fuel_price: 6,
  delivery_earnings: [{ platform_id: "alpha", gross_amount: 100 }, { platform_id: "beta", gross_amount: 50 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchDeliveryDays.mockResolvedValue([recordedDay]);
  fetchDeliveryPlatforms.mockResolvedValue(platforms);
  saveDeliveryDay.mockResolvedValue("day");
});

test("mostra o líquido estimado e disponibiliza edição com os dois ganhos gravados", async () => {
  render(<DeliveryDiary ownerId="owner" initialDate="2026-12-12" />);
  const summary = await screen.findByRole("region", { name: "Resumo do período" });
  expect(within(summary).getByText(/126,00/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /editar dia/i }));
  const form = screen.getByRole("form", { name: "Editar dia de trabalho" });
  expect(within(form).getByLabelText("Quilometragem do dia (km)")).toHaveValue("110");
  expect(within(form).getByLabelText("Ganho bruto 1 (R$)")).toHaveValue("100");
  expect(within(form).getByLabelText("Ganho bruto 2 (R$)")).toHaveValue("50");
  fireEvent.change(within(form).getByLabelText("Ganho bruto 1 (R$)"), { target: { value: "120,50" } });
  fireEvent.click(within(form).getByRole("button", { name: "Salvar dia" }));
  await waitFor(() => expect(saveDeliveryDay).toHaveBeenCalledWith(recordedDay, {
    date: "2026-12-12", distance: 110, efficiency: 27.5, price: 6,
    earnings: [{ platform_id: "alpha", gross_amount: 120.5 }, { platform_id: "beta", gross_amount: 50 }],
  }));
});

test("troca semana por mês e não mostra líquido com o preço do combustível ausente", async () => {
  fetchDeliveryDays.mockResolvedValue([{ ...recordedDay, fuel_price: null }]);
  render(<DeliveryDiary ownerId="owner" initialDate="2026-12-12" />);
  const summary = await screen.findByRole("region", { name: "Resumo do período" });
  expect(within(summary).getByText(/estimativa incompleta/i)).toBeInTheDocument();
  expect(within(summary).queryByText(/126,00|150,00.*líquido/i)).not.toBeInTheDocument();
  expect(fetchDeliveryDays).toHaveBeenCalledWith("owner", { start: "2026-12-07", end: "2026-12-13" });
  fireEvent.change(screen.getByLabelText("Período"), { target: { value: "month" } });
  await waitFor(() => expect(fetchDeliveryDays).toHaveBeenLastCalledWith("owner", { start: "2026-12-01", end: "2026-12-31" }));
});

test("arquiva plataforma sem apagar seus ganhos do diário", async () => {
  saveDeliveryPlatform.mockResolvedValue({ ...platforms[0], active: false });
  render(<DeliveryDiary ownerId="owner" initialDate="2026-12-12" />);
  fireEvent.click(await screen.findByRole("button", { name: "Arquivar App Alfa" }));
  await screen.findByRole("button", { name: "Reativar App Alfa" });
  const days = screen.getByRole("region", { name: "Dias registrados" });
  expect(within(days).getByText(/App Alfa:/)).toBeInTheDocument();
  expect(saveDeliveryPlatform).toHaveBeenCalledWith("owner", "alpha", { active: false });
});
