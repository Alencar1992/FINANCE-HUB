import { describe, expect, it } from "vitest";
import { activePeople, buildDebtCollection, normalizePersonName } from "../src/features/debts/debt-responsibles";

const person = { id: "p1", name: "Pessoa Teste", active: true, is_default: true };

describe("responsáveis e saldos de dívida", () => {
  it("mantém a seleção existente quando a pessoa foi arquivada, sem oferecê-la em novas despesas", () => {
    const archived = { id: "p2", name: "Pessoa Arquivada", active: false };
    expect(activePeople([person, archived]).map(item => item.id)).toEqual(["p1"]);
    expect(activePeople([person, archived], "p2").map(item => item.id)).toEqual(["p1", "p2"]);
  });

  it("reúne cartões e dívidas diretas pelo responsável, não pelo credor", () => {
    const cards = [
      { id: "1", responsible_id: "p1", description: "Compra", purchased_by: "Nome antigo", status: "open", first_due_date: "2026-12-25", installment_amount: 33.33, installment_count: 3, paid_installments: 2, total_amount: 100 },
      { id: "2", responsible_id: "p2", purchased_by: "Pessoa Teste", status: "open", total_amount: 100 },
      { id: "3", responsible_id: "p1", status: "paid", total_amount: 50 },
    ];
    const obligations = [
      { id: "1", responsible_id: "p1", direction: "payable", counterparty_name: "Credor diferente", description: "Empréstimo", status: "overdue", remaining_amount: 79.01 },
      { id: "2", direction: "receivable", counterparty_name: "  PESSOA   TESTE ", description: "Compra direta", status: "open", remaining_amount: 30 },
      { id: "3", direction: "payable", counterparty_name: "Pessoa Teste", status: "open", remaining_amount: 20 },
      { id: "4", responsible_id: "p1", status: "cancelled", remaining_amount: 100 },
    ];
    const result = buildDebtCollection(person, [...cards, cards[0]], obligations);
    expect(result.items.map(({ key, amount }) => [key, amount])).toEqual([["card:1", 33.34], ["obligation:1", 79.01], ["obligation:2", 30]]);
    expect(result.total).toBe(142.35);
    expect(buildDebtCollection(person, cards, obligations)).toEqual(result);
  });

  it("normaliza espaços e caixa sem juntar nomes diferentes", () => {
    expect(normalizePersonName("  Pessoa    Teste ")).toBe("PESSOA TESTE");
    expect(normalizePersonName("An A")).not.toBe(normalizePersonName("Ana"));
  });
});
