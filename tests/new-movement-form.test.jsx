import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { NewMovementForm } from "../src/features/movements/NewMovementForm";

test.each([["in", false], ["out", false], ["payable", true], ["receivable", true]])("oferece um único formulário para o tipo %s", async (type, debt) => {
  const save = vi.fn(async () => true);
  render(<NewMovementForm onSave={save} />);
  fireEvent.change(screen.getByLabelText("Tipo de lançamento"), { target: { value: type } });
  expect(Boolean(screen.queryByText("Responsável pela dívida"))).toBe(debt);
  expect(Boolean(screen.queryByLabelText("Nome do credor"))).toBe(type === "payable");
  expect(Boolean(screen.queryByLabelText(/recorrente mensal/))).toBe(!debt);
  fireEvent.change(screen.getByLabelText("Descrição"), { target: { value: "Teste" } });
  fireEvent.change(screen.getByLabelText("Valor total"), { target: { value: "130001" } });
  expect(screen.getByLabelText("Valor total")).toHaveValue("1.300,01");
  const form = screen.getByRole("form", { name: "Novo lançamento" });
  fireEvent.submit(form);
  fireEvent.submit(form);
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][0].get("type")).toBe(type);
  expect(save.mock.calls[0][0].get("total")).toBe("1.300,01");
});

test("uma resposta incerta preserva o identificador e o tipo no reenvio", async () => {
  const save = vi.fn(async () => undefined);
  render(<NewMovementForm onSave={save} />);
  fireEvent.change(screen.getByLabelText("Tipo de lançamento"), { target: { value: "out" } });
  const form = screen.getByRole("form", { name: "Novo lançamento" });
  fireEvent.submit(form);
  await waitFor(() => expect(screen.getByRole("button", { name: "Salvar lançamento" })).toBeEnabled());
  expect(screen.getByLabelText("Tipo de lançamento")).toBeDisabled();
  fireEvent.submit(form);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(save.mock.calls[1][0].get("type")).toBe("out");
  expect(save.mock.calls[1][1]).toBe(save.mock.calls[0][1]);
});
