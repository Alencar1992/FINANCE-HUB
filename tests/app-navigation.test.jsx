import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const mounted = vi.hoisted(() => ({ element: null }));
const database = vi.hoisted(() => ({ writes: [], transactions: [] }));
vi.mock("react-dom/client", async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    createRoot: (container, options) => container
      ? original.createRoot(container, options)
      : { render: (element) => { mounted.element = element; } },
  };
});
vi.mock("../src/features/auth/AuthGate", () => ({
  AuthGate: ({ renderApp }) => renderApp({ id: "owner-1", name: "Perfil Teste", expense_plan_enabled: true, streaming_enabled: true }),
}));
vi.mock("../src/lib/supabase", () => ({
  supabase: {
    rpc: async () => ({ data: 0 }),
    from: table => {
      const query = {};
      let pending = null;
      for (const name of ["select", "eq", "neq", "in", "is", "gte", "lte", "limit", "order", "range"]) query[name] = () => query;
      query.upsert = row => { pending = row; database.writes.push({ table, row }); return query; };
      query.maybeSingle = async () => ({ data: pending ? { id: pending.id } : null, error: null });
      query.then = resolve => Promise.resolve({ data: table === "transactions" ? database.transactions : table === "debt_people" ? [{ id: "holder", name: "Pessoa teste", active: true, is_default: true }] : [], count: 0, error: null }).then(resolve);
      return query;
    },
  },
}));

import "../src/main";

beforeEach(() => {
  database.writes.length = 0;
  database.transactions = [];
});

it("abre a Central de Salário pelo atalho do cabeçalho sem salvar configurações", async () => {
  render(mounted.element);
  const header = within(screen.getByRole("heading", { level: 1 }).closest("header"));
  fireEvent.click(header.getByRole("button", { name: "Central de Salário" }));
  expect(await screen.findByRole("heading", { name: "Central de salário" })).toBeVisible();
  expect(await screen.findByLabelText("Pagar no 5º dia útil")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(screen.queryByRole("heading", { name: "Central de salário" })).not.toBeInTheDocument();
  expect(database.writes).toEqual([]);
});

it("abre Reserva Alencar e oferece as duas origens do aporte", async () => {
  render(mounted.element);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Menu superior" })).getByRole("button", { name: "Reserva Alencar" }));
  const add = await screen.findByRole("button", { name: "Adicionar aporte avulso" });
  fireEvent.click(add);
  const form = within(screen.getByRole("form", { name: "Aporte avulso" }));
  expect(form.getByRole("option", { name: "Saiu do meu saldo" })).toBeInTheDocument();
  expect(form.getByRole("option", { name: "Valor já guardado fora do app" })).toBeInTheDocument();
  expect(form.getByRole("button", { name: "Registrar aporte" })).toBeDisabled();
  expect(screen.getByRole("region", { name: "Plano de quitação com Entregas" })).toBeVisible();
});

it.each([
  [1200, 300, "100%", "25%", "R$ 900,00"],
  [200, 400, "50%", "100%", "-R$ 200,00"],
  [0, 0, "0%", "0%", "R$ 0,00"],
])("compara %s de receitas e %s de despesas na mesma escala", async (income, expense, incomeBar, expenseBar, balance) => {
  database.transactions = [
    { id: "in", name: "Entrada teste", transaction_type: "income", amount: income, transaction_date: "2026-12-11", status: "received" },
    { id: "out", name: "Saída teste", transaction_type: "expense", amount: expense, transaction_date: "2026-12-12", status: "paid" },
  ];
  render(mounted.element);
  const summary = within(screen.getByRole("region", { name: "Resumo financeiro" }));
  await waitFor(() => {
    expect(summary.getByText(income.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " "), { selector: "[data-flow='income'] strong" })).toBeVisible();
    expect(summary.getByText(expense.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " "), { selector: "[data-flow='expense'] strong" })).toBeVisible();
    expect(summary.getByText(balance, { selector: ".summary-balance strong" })).toBeVisible();
    expect(summary.getByTestId("income-bar")).toHaveStyle({ width: incomeBar });
    expect(summary.getByTestId("expense-bar")).toHaveStyle({ width: expenseBar });
  });
  fireEvent.click(summary.getByRole("button", { name: "Relatório" }));
  expect(await screen.findByRole("heading", { name: "Relatórios", level: 2 })).toBeInTheDocument();
});

it("oferece o menu superior no PC e mantém os módulos em Mais no celular", async () => {
  render(mounted.element);

  const desktop = within(screen.getByRole("navigation", { name: "Menu superior" }));
  expect(desktop.queryByRole("button", { name: "Calendário" })).not.toBeInTheDocument();
  expect(desktop.getByRole("button", { name: "Relatórios" })).toBeInTheDocument();
  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

  const mobile = within(screen.getByRole("navigation", { name: "Navegação principal no celular" }));
  fireEvent.click(mobile.getByRole("button", { name: "Mais" }));
  const drawer = within(screen.getByRole("complementary"));
  expect(drawer.queryByRole("button", { name: "Calendário" })).not.toBeInTheDocument();
  expect(drawer.getByRole("button", { name: "Eliminar despesas" })).toBeInTheDocument();
  fireEvent.click(drawer.getByRole("button", { name: "Relatórios" }));
  expect(await screen.findByRole("button", { name: "Exportar CSV" })).toBeInTheDocument();
  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
});

it("mantém Eu devo e Me devem para gestão e abre o cadastro de quatro tipos só em Movimentações", async () => {
  render(mounted.element);
  const desktop = within(screen.getByRole("navigation", { name: "Menu superior" }));
  for (const [page, heading] of [["Me devem", "Total a receber"], ["Eu devo", "Total que eu devo"]]) {
    fireEvent.click(desktop.getByRole("button", { name: page }));
    expect(await screen.findByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Novo cadastro" })).not.toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Novo lançamento" })).not.toBeInTheDocument();
  }
  fireEvent.click(desktop.getByRole("button", { name: "Movimentações" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Novo lançamento" }).at(-1));
  const form = within(screen.getByRole("form", { name: "Novo lançamento" }));
  expect(within(form.getByLabelText("Tipo de lançamento")).getAllByRole("option").map(option => option.textContent))
    .toEqual(["Entrada", "Saída", "Eu devo", "Me devem"]);
});

it.each([
  ["in", "transactions", { transaction_type: "income", status: "pending" }],
  ["out", "transactions", { transaction_type: "expense", status: "pending" }],
  ["payable", "obligations", { direction: "payable", status: "open", counterparty_name: "Oficina" }],
  ["receivable", "obligations", { direction: "receivable", status: "open", counterparty_name: "Pessoa teste" }],
])("salva o cadastro %s apenas no módulo correto, sem duplicar caixa", async (type, table, fields) => {
  render(mounted.element);
  const desktop = within(screen.getByRole("navigation", { name: "Menu superior" }));
  fireEvent.click(desktop.getByRole("button", { name: "Movimentações" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Novo lançamento" }).at(-1));
  const editor = within(screen.getByRole("form", { name: "Novo lançamento" }));
  fireEvent.change(editor.getByLabelText("Tipo de lançamento"), { target: { value: type } });
  fireEvent.change(editor.getByLabelText("Descrição"), { target: { value: "Lançamento teste" } });
  fireEvent.change(editor.getByLabelText("Valor total"), { target: { value: "130001" } });
  if (type === "payable") fireEvent.change(editor.getByLabelText("Nome do credor"), { target: { value: "Oficina" } });
  if (table === "obligations") await waitFor(() => expect(editor.getByLabelText("Responsável pela dívida")).toHaveValue("holder"));
  fireEvent.click(editor.getByRole("button", { name: "Salvar lançamento" }));
  await waitFor(() => expect(screen.queryByRole("form", { name: "Novo lançamento" })).not.toBeInTheDocument());
  expect(database.writes).toEqual([{ table, row: expect.objectContaining({ owner_id: "owner-1", total_amount: 1300.01, ...fields }) }]);
});

it.each(["payable", "receivable"])("registra retroativo em %s sem dar baixa no mês atual ou criar caixa", async (type) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 13, 12));
  try {
    render(mounted.element);
    fireEvent.click(within(screen.getByRole("navigation", { name: "Menu superior" })).getByRole("button", { name: "Movimentações" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Novo lançamento" }).at(-1));
    const form = within(screen.getByRole("form", { name: "Novo lançamento" }));
    fireEvent.change(form.getByLabelText("Tipo de lançamento"), { target: { value: type } });
    if (type === "payable") fireEvent.change(form.getByLabelText("Nome do credor"), { target: { value: "Loja" } });
    fireEvent.change(form.getByLabelText("Descrição"), { target: { value: "iPhone" } });
    fireEvent.change(form.getByLabelText("Valor total"), { target: { value: "280001" } });
    fireEvent.click(form.getByLabelText("Parcelar este valor"));
    fireEvent.change(form.getByLabelText("Quantidade de parcelas"), { target: { value: "14" } });
    fireEvent.change(form.getByLabelText("Primeiro vencimento"), { target: { value: "2026-06-10" } });
    fireEvent.click(form.getByLabelText("Dívida retroativa"));
    const save = form.getByRole("button", { name: "Salvar lançamento" });
    expect(save).toBeDisabled();
    expect(database.writes).toEqual([]);
    fireEvent.click(form.getByRole("radio", { name: "Sim, até o mês anterior" }));
    expect(form.getByText("6 pagas · 8 pendentes")).toBeInTheDocument();
    expect(form.getByText(/10\/12\/2026.*vencida/i)).toBeInTheDocument();
    await waitFor(() => expect(form.getByLabelText("Responsável pela dívida")).toHaveValue("holder"));
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("form", { name: "Novo lançamento" })).not.toBeInTheDocument());
    expect(database.writes).toEqual([{ table: "obligations", row: expect.objectContaining({
      owner_id: "owner-1", direction: type, total_amount: 2800.01, paid_installments: 6,
      remaining_amount: 1600.01, due_day_anchor: 10, next_due_date: "2026-12-10", status: "overdue",
    }) }]);
  } finally {
    vi.useRealTimers();
  }
});
