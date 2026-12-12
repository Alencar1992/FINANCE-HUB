import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import ExpenseElimination from "../src/ExpenseElimination";

vi.mock("../src/features/debts/DebtPeople", () => ({
  useDebtPeople: () => ({ people: [{ id: "p1", name: "Pessoa Teste", active: true, is_default: true }], defaultId: "p1", status: "ready" }),
  DebtPersonField: () => <input type="hidden" name="responsible_id" value="p1" />,
  ManageDebtPeople: () => null,
}));
vi.mock("../src/lib/supabase", () => ({
  supabase: { from: table => {
    const q = { insert: async () => ({ error: null }) };
    for (const key of ["select", "eq", "neq", "in", "order", "range"]) q[key] = () => q;
    q.then = resolve => Promise.resolve({ data: table === "obligations" ? [{ id: "1", status: "open", responsible_id: "p1", description: "Conserto", remaining_amount: 45, direction: "payable", counterparty_name: "Oficina" }] : table === "expense_plan_items" ? [{id:"m1", name:"Manual selecionado", responsible_id:"p1", status:"active", installment_amount:20, current_installment:1, total_installments:1}, {id:"m2",name:"De outra pessoa", responsible_id:"p2", status:"active", installment_amount:90,current_installment:1,total_installments:1}] : [] }).then(resolve);
    return q;
  } },
}));

it("consulta o saldo da pessoa sem mostrar os antigos cards de projeção", async () => {
  render(<ExpenseElimination owner={{ id: "test" }} notify={vi.fn()} />);
  expect(await screen.findByRole("button", { name: "Registrar gasto" })).toBeEnabled();
  expect(screen.queryByText("Modelo Quitação")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Coletar dívidas" }));
  expect(await screen.findByText("Conserto")).toBeInTheDocument();
  expect(screen.getByText(/Dívida direta · Oficina/)).toBeInTheDocument();
  expect(screen.getByText(/20,00.*gastos manuais da pessoa/)).toBeInTheDocument();
});

it("rejeita um valor digitado com texto em vez de lançar milhares de reais", async () => {
  const notify = vi.fn();
  render(<ExpenseElimination owner={{ id: "test" }} notify={notify} />);
  fireEvent.click(screen.getByRole("button", { name: "Registrar gasto" }));
  fireEvent.change(screen.getByLabelText("Descrição"), { target: { value: "Teste" } });
  fireEvent.change(screen.getByLabelText("Valor da parcela (R$)"), { target: { value: "30x40" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar gasto" }));
  expect(notify).toHaveBeenCalledWith("Confira a descrição, o valor e a quantidade de parcelas.");
});
