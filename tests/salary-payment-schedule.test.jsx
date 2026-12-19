import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { SalaryPaymentSchedule } from "../src/features/salary/SalaryPaymentSchedule";

function Form({ loadPreview }) {
  const [settings, setSettings] = useState({
    salary_day: 12, salary_on_fifth_business_day: false, salary_extra_holidays: [],
  });
  return <SalaryPaymentSchedule settings={settings} loadPreview={loadPreview}
    onChange={(key, value) => setSettings(current => ({ ...current, [key]: value }))} />;
}

test("exibe a data do 5º dia útil e restaura o dia fixo ao desmarcar", async () => {
  render(<Form loadPreview={vi.fn().mockResolvedValue("2027-01-07")} />);
  expect(screen.getByLabelText("Dia do pagamento")).toHaveValue(12);
  fireEvent.click(screen.getByRole("checkbox", { name: /5º dia útil/ }));
  expect(await screen.findByText("07/01/2027")).toBeVisible();
  fireEvent.click(screen.getByText("Feriados locais ou móveis"));
  expect(screen.queryByLabelText("Dia do pagamento")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: /5º dia útil/ }));
  expect(screen.getByLabelText("Dia do pagamento")).toHaveValue(12);
});

test("recalcula a prévia com um feriado extra e permite removê-lo", async () => {
  render(<Form loadPreview={async dates => dates.includes("2027-01-04") ? "2027-01-08" : "2027-01-07"} />);
  fireEvent.click(screen.getByRole("checkbox", { name: /5º dia útil/ }));
  expect(await screen.findByText("07/01/2027")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Data do feriado extra"), { target: { value: "2027-01-04" } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar feriado" }));
  expect(await screen.findByText("08/01/2027")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Remover 04/01/2027" }));
  expect(await screen.findByText("07/01/2027")).toBeVisible();
});
