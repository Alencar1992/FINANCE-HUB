import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import ExpenseElimination from "../src/ExpenseElimination";

const db = vi.hoisted(() => ({ holder: "p1", writes: [], reads: [], setup: [] }));
beforeEach(() => { db.holder = "p1"; db.writes = []; db.reads = []; db.setup = []; });

vi.mock("../src/features/debts/DebtPeople", () => ({
  useDebtPeople: () => ({ people: [{ id: "p1", name: "Pessoa Teste", active: true, is_default: false }, { id:"p2", name:"Outra pessoa", active:true, is_default:true }], defaultId: "p2", status: "ready" }),
  ManageDebtPeople: () => null,
}));
vi.mock("../src/lib/supabase", () => ({
  supabase: { rpc: async (_name, payload) => { db.setup.push(payload); db.holder = payload.p_holder_id; return {error:null}; }, from: table => {
    db.reads.push(table);
    const q = { insert: async payload => { db.writes.push(payload); return { error: null }; }, maybeSingle: async () => ({ data: db.holder ? { holder_id: db.holder } : null, error: null }) };
    for (const key of ["select", "eq", "neq", "in", "order", "range"]) q[key] = () => q;
    q.then = resolve => Promise.resolve({ data: table === "obligations" ? [{ id: "1", status: "open", responsible_id: "p1", description: "Conserto", remaining_amount: 45, direction: "payable", counterparty_name: "Oficina" }] : table === "expense_plan_items" ? [{id:"m1", name:"Manual selecionado", responsible_id:"p1", status:"active", installment_amount:20, current_installment:1, total_installments:1}, {id:"m2",name:"De outra pessoa", responsible_id:"p2", status:"active", installment_amount:90,current_installment:1,total_installments:1}] : [] }).then(resolve);
    return q;
  } },
}));

it("consulta o saldo da pessoa sem mostrar os antigos cards de projeção", async () => {
  render(<ExpenseElimination owner={{ id: "test" }} notify={vi.fn()} />);
  expect(await screen.findByRole("button", { name: "Registrar gasto" })).toBeEnabled();
  expect(screen.queryByText("Modelo Quitação")).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.queryByText("De outra pessoa")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Coletar dívidas" }));
  expect(await screen.findByText("Conserto")).toBeInTheDocument();
  expect(screen.getByText(/Dívida direta · Oficina/)).toBeInTheDocument();
  expect(screen.getByText(/20,00.*gastos manuais da pessoa/)).toBeInTheDocument();
});

it("não usa o padrão de lançamentos para preencher um plano ainda não configurado", async () => {
  db.holder = null;
  const ask = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<ExpenseElimination owner={{ id: "test" }} notify={vi.fn()} ask={ask} />);
  const input = await screen.findByLabelText("Titular inicial do plano");
  expect(input).toHaveValue("");
  expect(screen.queryByRole("button", { name: "Coletar dívidas" })).not.toBeInTheDocument();
  expect(db.reads).not.toContain("expense_plan_items");
  fireEvent.change(input, {target:{value:"p1"}});
  fireEvent.click(screen.getByRole("button", {name:"Definir titular"}));
  await screen.findByRole("button", {name:"Definir titular"});
  expect(db.setup).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", {name:"Definir titular"}));
  expect(await screen.findByRole("button", { name: "Coletar dívidas" })).toBeEnabled();
  expect(db.setup).toEqual([{p_holder_id:"p1"}]);
});

it("rejeita um valor digitado com texto e salva valores válidos só para o titular", async () => {
  const notify = vi.fn();
  render(<ExpenseElimination owner={{ id: "test" }} notify={notify} />);
  fireEvent.click(await screen.findByRole("button", { name: "Registrar gasto" }));
  fireEvent.change(screen.getByLabelText("Descrição"), { target: { value: "Teste" } });
  fireEvent.change(screen.getByLabelText("Valor da parcela (R$)"), { target: { value: "30x40" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar gasto" }));
  expect(notify).toHaveBeenCalledWith("Confira a descrição, o valor e a quantidade de parcelas.");
  expect(db.writes).toHaveLength(0);
  fireEvent.change(screen.getByLabelText("Valor da parcela (R$)"), { target: { value: "1.234,56" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar gasto" }));
  expect(db.writes).toEqual([expect.objectContaining({responsible_id:"p1", installment_amount:1234.56})]);
  await screen.findByRole("button", {name:"Registrar gasto"});
});
