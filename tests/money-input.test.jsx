import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { MoneyInput } from "../src/components/MoneyInput";

test("digita em centavos, cola valor e limpa o campo sem enviar zero", () => {
  render(<form aria-label="Cadastro"><label>Valor<MoneyInput name="amount" /></label></form>);
  const input = screen.getByLabelText("Valor");
  for (const digit of "130001") fireEvent.change(input, { target: { value: input.value + digit } });
  expect(input).toHaveValue("1.300,01");
  expect(new FormData(screen.getByRole("form")).get("amount")).toBe("1.300,01");
  fireEvent.paste(input, { clipboardData: { getData: () => "R$ 1.300,1" } });
  expect(input).toHaveValue("1.300,10");
  fireEvent.change(input, { target: { value: "" } });
  expect(input).toHaveValue("");
  fireEvent.change(input, { target: { value: "0" } });
  expect(input).toHaveValue("0,00");
});

test("reabre um número persistido sem deslocar os centavos", () => {
  render(<label>Valor<MoneyInput defaultValue={1300.01} /></label>);
  expect(screen.getByLabelText("Valor")).toHaveValue("1.300,01");
});
