import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const service = vi.hoisted(() => ({
  fetchLinkedMovements: vi.fn(),
  fetchMovementSource: vi.fn(),
  removeFinancialMovement: vi.fn(),
  updateFinancialMovement: vi.fn(),
}));

vi.mock("../src/features/movements/movements-service", () => service);

import { UnifiedMovements } from "../src/features/movements/UnifiedMovements";

const emptySource = { data: [], error: null };

describe("tela unificada de movimentações", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.fetchLinkedMovements.mockResolvedValue([
      emptySource,
      emptySource,
      emptySource,
    ]);
  });

  it("separa a receber e a pagar dos lançamentos próprios", async () => {
    service.fetchLinkedMovements.mockResolvedValue([{ data: [
      { id: "o-in", direction: "receivable", counterparty_name: "Ana", description: "Divisão", installment_amount: 25, status: "open" },
      { id: "o-out", direction: "payable", counterparty_name: "Loja", description: "Conserto", installment_amount: 80, status: "open" },
    ] }, emptySource, emptySource]);
    render(<UnifiedMovements owner={{ id: "owner" }} baseRows={[{ id: "in", name: "Salário", cat: "Receita", type: "in", value: 100 }]} open={vi.fn()} notify={vi.fn()} refresh={vi.fn()} />);
    await screen.findByText("Ana · Divisão");
    fireEvent.click(screen.getByRole("button", { name: "Me devem" }));
    expect(screen.getByText("Ana · Divisão")).toBeInTheDocument();
    expect(screen.queryByText("Loja · Conserto")).not.toBeInTheDocument();
    expect(screen.queryByText("Salário")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Eu devo" }));
    expect(screen.getByText("Loja · Conserto")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Receitas" }));
    expect(screen.getByText("Salário")).toBeInTheDocument();
    expect(screen.queryByText("Ana · Divisão")).not.toBeInTheDocument();
  });

  it("renderiza a lista e filtra receitas e despesas", async () => {
    render(
      <UnifiedMovements
        owner={{ id: "owner-1" }}
        baseRows={[
          {
            id: "income-1",
            name: "Salário",
            cat: "Receita",
            value: 5000,
            date: "05 set.",
            type: "in",
            status: "Recebido",
          },
          {
            id: "expense-1",
            name: "Mercado",
            cat: "Alimentação",
            value: 200,
            date: "06 set.",
            type: "out",
            status: "Pago",
          },
        ]}
        open={vi.fn()}
        notify={vi.fn()}
        refresh={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(service.fetchLinkedMovements).toHaveBeenCalledWith("owner-1"),
    );
    expect(screen.getByText("Salário")).toBeInTheDocument();
    expect(screen.getByText("Mercado")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Receitas" }));
    expect(screen.getByText("Salário")).toBeInTheDocument();
    expect(screen.queryByText("Mercado")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Despesas" }));
    expect(screen.queryByText("Salário")).not.toBeInTheDocument();
    expect(screen.getByText("Mercado")).toBeInTheDocument();
  });

  it("abre o editor correto para uma compra de cartão", async () => {
    service.fetchLinkedMovements.mockResolvedValue([
      emptySource,
      {
        data: [
          {
            id: "purchase-1",
            cards: { name: "Nubank" },
            description: "Mercado",
            purchased_by: "Próprio",
            installment_amount: "100",
            first_due_date: "2026-09-15",
            paid_installments: 0,
            installment_count: 2,
            status: "open",
          },
        ],
        error: null,
      },
      emptySource,
    ]);
    service.fetchMovementSource.mockResolvedValue({
      data: {
        id: "purchase-1",
        description: "Mercado",
        purchased_by: "Próprio",
        total_amount: "200",
        installment_count: 2,
        first_due_date: "2026-09-15",
        status: "open",
      },
      error: null,
    });

    render(
      <UnifiedMovements
        owner={{ id: "owner-2" }}
        baseRows={[]}
        open={vi.fn()}
        notify={vi.fn()}
        refresh={vi.fn()}
      />,
    );

    const edit = await screen.findByRole("button", {
      name: "Editar movimentação",
    });
    fireEvent.click(edit);

    expect(
      await screen.findByRole("heading", { name: "Editar movimentação" }),
    ).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText("Cartão de crédito")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Mercado")).toBeInTheDocument();
    expect(screen.getByDisplayValue("200,00")).toBeInTheDocument();
    expect(service.fetchMovementSource).toHaveBeenCalledWith(
      "owner-2",
      "card_purchase",
      "purchase-1",
    );
  });

  it("permite informar um credor diferente ao converter uma dívida vinculada em valor a pagar", async () => {
    const debt = { id: "ob-1", description: "Conserto", direction: "receivable", counterparty_name: "Pessoa inicial", responsible_id: "person-1", total_amount: 100, remaining_amount: 100, installment_amount: 100, installments: 1, next_due_date: "2026-12-20", status: "open" };
    service.fetchLinkedMovements.mockResolvedValue([{ data: [debt] }, emptySource, emptySource]);
    service.fetchMovementSource.mockResolvedValue({ data: debt });
    render(<UnifiedMovements owner={{ id: "owner-1" }} baseRows={[]} open={vi.fn()} notify={vi.fn()} refresh={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Editar movimentação" }));
    fireEvent.change(await screen.findByLabelText("Tipo financeiro"), { target: { value: "payable" } });
    expect(screen.getByLabelText("Credor")).not.toHaveAttribute("readonly");
  });

  it("mantém uma compra no débito como despesa à vista ao editar", async () => {
    const debit = { id: "debit-1", debit_card_id: "card-1", name: "Mercado", category: "Cartão de débito", total_amount: 20, transaction_date: "2026-12-12", transaction_type: "expense", installment_count: 1, status: "paid" };
    service.fetchMovementSource.mockResolvedValue({ data: debit });
    service.updateFinancialMovement.mockResolvedValue({ error: null });
    render(<UnifiedMovements owner={{ id: "owner-1" }} baseRows={[{ id: debit.id, name: debit.name, cat: debit.category, value: 20, type: "out", sourceLabel: "Cartão de débito", status: "Pago" }]} open={vi.fn()} notify={vi.fn()} refresh={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Editar movimentação" }));
    expect(await screen.findByRole("heading", { name: "Editar movimentação" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Quantidade de parcelas")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Movimentação recorrente mensal")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Valor total"), { target: { value: "21,50" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(service.updateFinancialMovement).toHaveBeenCalledWith("owner-1", "transaction", debit.id,
      expect.objectContaining({ transaction_type: "expense", total_amount: 21.50, installment_count: 1, is_recurring: false, status: "paid" })));
  });
  it("mantém compras editáveis quando assinaturas falham e permite recarregar", async () => {
    const purchase = {
      id: "credit-2", cards: { name: "Inter" }, description: "Revisão da moto",
      category: "Manutenção", purchased_by: "Lucas", status: "open", total_amount: 1581.4,
      installment_count: 10, installment_amount: 158.14, paid_installments: 3,
      purchase_date: "2026-08-12", first_due_date: "2026-12-10",
    };
    service.fetchLinkedMovements
      .mockResolvedValueOnce([emptySource, { data: [purchase] }, { error: { code: "PGRST201" } }])
      .mockResolvedValueOnce([emptySource, { data: [purchase] }, emptySource])
      .mockResolvedValue([emptySource, { data: [purchase] }, emptySource]);
    service.fetchMovementSource.mockResolvedValue({ data: purchase, error: null });
    service.updateFinancialMovement.mockResolvedValue({ error: null });
    const refresh = vi.fn();
    render(<UnifiedMovements owner={{ id: "owner-1" }} baseRows={[
      { id: "pay", type: "in", name: "Salário", cat: "Salário", value: 1000, rawDate: "2026-12-05", rawStatus: "received" },
    ]} open={vi.fn()} notify={vi.fn()} refresh={refresh} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("cobranças de assinaturas");
    fireEvent.click(screen.getByRole("button", { name: "Cartão de crédito" }));
    fireEvent.change(screen.getByLabelText("Buscar lançamento"), { target: { value: "revisao" } });
    expect(screen.getByText("Inter · Revisão da moto")).toBeVisible();
    expect(screen.getByText("Fatura: 10/12/2026")).toBeVisible();
    expect(screen.queryByText("Salário")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Recarregar" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(refresh).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Editar movimentação" }));
    const editor = within(await screen.findByRole("dialog"));
    fireEvent.change(editor.getByLabelText("Descrição"), { target: { value: "Revisão da moto corrigida" } });
    fireEvent.click(editor.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(service.updateFinancialMovement).toHaveBeenCalledWith("owner-1", "card_purchase", "credit-2",
      expect.objectContaining({ description: "Revisão da moto corrigida", total_amount: 1581.4 })));
  });

});
