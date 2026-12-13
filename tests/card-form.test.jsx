import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { CardForm } from "../src/features/cards/CardForm";
import { cardPurchaseModes } from "../src/features/cards/card-rules";
import { maskBRL } from "../src/lib/finance";

const card = { id: "card-1", bank: "Banco", name: "Principal", card_type: "both", credit_limit: 1130.10, closing_day: 8, due_day: 15, expiry_month: "2029-06-01" };

test("preenche edição, exibe limite brasileiro e não salva ao cancelar", () => {
  const onSave = vi.fn(), onCancel = vi.fn();
  render(<CardForm card={card} onSave={onSave} onCancel={onCancel} />);
  expect(screen.getByLabelText("Limite de crédito (R$)")).toHaveValue("1.130,10");
  expect(screen.getByLabelText("Validade do cartão (opcional)")).toHaveValue("2029-06");
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(onCancel).toHaveBeenCalledOnce();
  expect(onSave).not.toHaveBeenCalled();
});

test("formata dígito por dígito, aceita colagem e salva o mesmo número", () => {
  const onSave = vi.fn();
  render(<CardForm card={card} onSave={onSave} onCancel={() => {}} />);
  const field = screen.getByLabelText("Limite de crédito (R$)");
  fireEvent.change(field, { target: { value: "" } });
  expect(field).toHaveValue("");
  fireEvent.change(field, { target: { value: "1" } });
  expect(field).toHaveValue("0,01");
  fireEvent.change(field, { target: { value: "0,0" } });
  expect(field).toHaveValue("");
  for (const digit of "113010") fireEvent.change(field, { target: { value: field.value + digit } });
  expect(field).toHaveValue("1.130,10");
  fireEvent.change(field, { target: { value: "R$ 1.130,10" } });
  expect(field).toHaveValue("1.130,10");
  fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ credit_limit: 1130.10, closing_day: 8, due_day: 15, expiry_month: "2029-06-01" }));
});

test("cartão só de débito não envia limite nem datas de fatura", () => {
  const onSave = vi.fn();
  render(<CardForm card={card} onSave={onSave} onCancel={() => {}} />);
  fireEvent.change(screen.getByLabelText("Tipo de cartão"), { target: { value: "debit" } });
  expect(screen.getByLabelText("Limite de crédito (R$)")).not.toBeVisible();
  expect(screen.getByLabelText("Dia do vencimento da fatura")).not.toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ card_type: "debit", credit_limit: 0, closing_day: null, due_day: null }));
});

test("permite apenas as modalidades do cartão ativo", () => {
  expect(cardPurchaseModes({ active: true, card_type: "both" })).toEqual(["credit", "debit"]);
  expect(cardPurchaseModes({ active: true, card_type: "debit" })).toEqual(["debit"]);
  expect(cardPurchaseModes({ active: true })).toEqual(["credit"]);
  expect(cardPurchaseModes({ active: false, card_type: "both" })).toEqual([]);
  expect(maskBRL("-15,00")).toBeNull();
  expect(maskBRL("000")).toBe("0,00");
  expect(maskBRL("99999999999999")).toBe("999.999.999.999,99");
  expect(maskBRL("999999999999999")).toBeNull();
});
