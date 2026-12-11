import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const service = vi.hoisted(() => ({
  fetchLinkedMovements: vi.fn(),
  fetchObligationContacts: vi.fn(),
  fetchMovementSource: vi.fn(),
  removeFinancialMovement: vi.fn(),
  settleObligationInstallment: vi.fn(),
  settleOwnTransaction: vi.fn(),
  updateFinancialMovement: vi.fn(),
}));

vi.mock("../src/features/movements/movements-service", () => service);

import { UnifiedMovements } from "../src/features/movements/UnifiedMovements";

const emptySource = { data: [], error: null };

describe("tela unificada de movimentações", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.fetchObligationContacts.mockResolvedValue({ data: [], error: null });
    service.fetchLinkedMovements.mockResolvedValue([
      emptySource,
      emptySource,
      emptySource,
    ]);
  });

  it("reúne contas a receber e a pagar e confirma apenas a parcela exibida", async () => {
    const receivable = {
      id: "r1", direction: "receivable", counterparty_name: "Vitória",
      description: "Netflix", next_due_date: "2026-12-15", status: "open",
      installments: 2, paid_installments: 0, installment_amount: 25, remaining_amount: 50,
    };
    service.fetchLinkedMovements.mockResolvedValue([
      { data: [receivable, { ...receivable, id: "p1", direction: "payable", counterparty_name: "Fornecedor", description: "Reparo" }], error: null },
      emptySource, emptySource,
    ]);
    service.settleObligationInstallment.mockResolvedValue({ data: { status: "settled", obligation: { status: "open" } }, error: null });
    const ask = vi.fn().mockResolvedValue(true);
    const notify = vi.fn();
    render(<UnifiedMovements owner={{ id: "owner-1" }} baseRows={[]} open={vi.fn()} notify={notify} refresh={vi.fn()} ask={ask} />);
    fireEvent.click(screen.getByRole("button", { name: "A receber" }));
    expect(await screen.findByRole("heading", { name: "Vitória" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Fornecedor" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Receber" }));
    await waitFor(() => expect(service.settleObligationInstallment).toHaveBeenCalledWith("owner-1", "r1", 0, 25));
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: "Registrar recebimento" }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Recebimento registrado."));
    fireEvent.click(screen.getByRole("button", { name: "A pagar" }));
    expect(await screen.findByRole("heading", { name: "Fornecedor" })).toBeVisible();
  });

  it("oferece baixa rápida de despesa simples e não de recorrência", async () => {
    const row = { id: "p-1", source: "transaction", name: "Aluguel", type: "out", value: 60, rawStatus: "pending", status: "Pendente" };
    service.settleOwnTransaction.mockResolvedValue({ data: { status: "settled" }, error: null });
    const ask = vi.fn().mockResolvedValue(true);
    const notify = vi.fn();
    render(<UnifiedMovements owner={{ id: "owner-1" }} baseRows={[row, { ...row, id: "p-2", name: "Recorrente", isRecurring: true }]}
      open={vi.fn()} notify={notify} refresh={vi.fn()} ask={ask} />);
    fireEvent.click(screen.getByRole("button", { name: "Pagar" }));
    await waitFor(() => expect(service.settleOwnTransaction).toHaveBeenCalledWith("owner-1", row));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Pagamento registrado."));
  });

  it("renderiza a lista e filtra receitas e despesas", async () => {
    const open = vi.fn();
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
        open={open}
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

    fireEvent.click(screen.getByRole("button", { name: "Novo lançamento" }));
    expect(open).toHaveBeenCalledTimes(1);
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
            installment_count: 2,
            status: "open",
            paid_installments: 1,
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
    expect(screen.getByText(/15 (?:de )?out/)).toBeVisible();
    fireEvent.click(edit);

    expect(
      await screen.findByRole("heading", { name: "Editar movimentação" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Cartão de crédito")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Mercado")).toBeInTheDocument();
    expect(screen.getByDisplayValue("200,00")).toBeInTheDocument();
    expect(service.fetchMovementSource).toHaveBeenCalledWith(
      "owner-2",
      "card_purchase",
      "purchase-1",
    );
  });
});
