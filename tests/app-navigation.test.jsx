import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const mounted = vi.hoisted(() => ({
  element: null,
  owner: { id: "owner-1", name: "Perfil Teste", expense_plan_enabled: true, streaming_enabled: true },
}));
const database = vi.hoisted(() => ({ writes: [], transactions: [], cards: [], charges: [], registrations: [] }));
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
  AuthGate: ({ renderApp }) => renderApp(mounted.owner),
}));
vi.mock("../src/lib/supabase", () => ({
  supabase: {
    rpc: async (name, args) => {
      if (name === "register_credit_movement") database.registrations.push(args);
      return { data: 0 };
    },
    from: table => {
      const query = {};
      let pending = null;
      let targetId;
      let chargeUpdate;
      for (const name of ["select", "neq", "in", "is", "gte", "lte", "limit", "order", "range", "not"]) query[name] = () => query;
      query.upsert = row => { pending = row; database.writes.push({ table, row }); return query; };
      query.eq = (key, value) => { if (key === "id") targetId = value; return query; };
      query.update = changes => { chargeUpdate = changes; return query; };
      query.maybeSingle = async () => {
        if (table === "subscription_charges" && chargeUpdate) {
          const charge = database.charges.find(row => row.id === targetId);
          if (charge) Object.assign(charge, chargeUpdate);
          return { data: charge ? { id: charge.id } : null, error: null };
        }
        return { data: pending ? { id: pending.id } : null, error: null };
      };
      query.then = resolve => Promise.resolve({ data: table === "transactions" ? database.transactions : table === "cards" ? database.cards : table === "subscription_charges" ? database.charges : table === "debt_people" ? [{ id: "holder", name: "Pessoa teste", active: true, is_default: true }] : [], count: 0, error: null }).then(resolve);
      return query;
    },
  },
}));

import "../src/main";

beforeEach(() => {
  database.writes.length = 0;
  database.transactions = [];
  database.cards = [];
  database.charges = [];
  database.registrations = [];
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

it("usa o nome do perfil na reserva e oferece as duas origens do aporte", async () => {
  render(mounted.element);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Menu superior" })).getByRole("button", { name: "Reserva Perfil Teste" }));
  expect(screen.getByRole("heading", { level: 1, name: "Reserva Perfil Teste" })).toBeVisible();
  expect(await screen.findByText("Total da Reserva Perfil Teste")).toBeVisible();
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

it("mantém Eu devo e Me devem para gestão e abre o cadastro de cinco tipos só em Movimentações", async () => {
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
    .toEqual(["Entrada", "Saída", "Eu devo", "Me devem", "Compra no cartão de crédito"]);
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

it("cadastra Netflix no crédito com duas pessoas e sugere a categoria recorrente", async () => {
  database.cards = [{ id: "credit-card", name: "Meu cartão", bank: "Banco", active: true, card_type: "credit", closing_day: 3, due_day: 10 }];
  render(mounted.element);
  fireEvent.click(within(screen.getByRole("heading", { level: 1 }).closest("header")).getByRole("button", { name: "Nova movimentação", exact: true }));
  const form = within(screen.getByRole("form", { name: "Novo lançamento" }));
  fireEvent.change(form.getByLabelText("Tipo de lançamento"), { target: { value: "credit" } });
  fireEvent.change(await form.findByLabelText("Cartão de crédito"), { target: { value: "credit-card" } });
  fireEvent.change(form.getByLabelText("Descrição"), { target: { value: "Netflix" } });
  expect(form.getByLabelText("Categoria")).toHaveValue("Assinaturas");
  expect(form.getByLabelText("Assinatura recorrente mensal")).toBeChecked();
  fireEvent.change(form.getByLabelText("Valor total"), { target: { value: "5590" } });
  fireEvent.click(form.getByLabelText("Assinatura dividida"));
  fireEvent.click(form.getByRole("button", { name: "Adicionar pessoa" }));
  for (const [index, name] of ["Ana", "Bia"].entries()) {
    fireEvent.change(form.getAllByLabelText("Nome", { exact: true })[index], { target: { value: name } });
    fireEvent.change(form.getAllByLabelText("WhatsApp", { exact: true })[index], { target: { value: "1199999999" + index } });
    fireEvent.change(form.getAllByLabelText("Valor da parte")[index], { target: { value: "1500" } });
  }
  await waitFor(() => expect(form.getByLabelText("Responsável pela dívida")).toHaveValue("holder"));
  fireEvent.click(form.getByRole("button", { name: "Salvar lançamento" }));
  await waitFor(() => expect(database.registrations).toHaveLength(1));
  expect(database.registrations[0].p_details).toMatchObject({
    card_id: "credit-card", total: 55.9, category: "Assinaturas", recurring: true, shared: true,
    installments: 1, payment_day: 31, participants: [
      { name: "Ana", phone: "55" + "1199999999" + "0", amount: 15 },
      { name: "Bia", phone: "55" + "1199999999" + "1", amount: 15 },
    ],
  });
  expect(database.writes).toEqual([]);
});

it("mostra somente as pendências no fim do mês e abre Assinaturas pelo aviso", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T15:00:00Z"));
  try {
    const details = { amount: 15, reference_month: "2026-12-01", due_date: "2026-12-31", subscriptions: { name: "Netflix" } };
    database.charges = [
      { ...details, id: "pending", status: "pending", participant_name: "Ana", phone: "11999999990" },
      { ...details, id: "paid", status: "paid", participant_name: "Bia" },
    ];
    render(mounted.element);
    const reminder = within(await screen.findByRole("region", { name: "Pendências de assinaturas" }));
    expect(reminder.getByText(/Ana · Netflix/)).toBeVisible();
    expect(reminder.queryByText(/Bia/)).not.toBeInTheDocument();
    fireEvent.click(reminder.getByRole("button", { name: "Abrir Assinaturas" }));
    expect(await screen.findByRole("heading", { name: "Cobranças por pessoa" })).toBeVisible();
    expect(await screen.findByText("Pago", { exact: true })).toBeVisible();
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    try {
      fireEvent.click(screen.getByRole("button", { name: "Cobrar pelo WhatsApp" }));
      const [url] = open.mock.calls[0];
      expect(new URL(url).pathname).toBe("/5511999999990");
      expect(new URL(url).searchParams.get("text")).toContain("Netflix");
    } finally { open.mockRestore(); }
    fireEvent.click(screen.getByRole("button", { name: "Marcar como pago" }));
    await waitFor(() => expect(screen.getAllByText("Pago", { exact: true })).toHaveLength(2));
    fireEvent.click(within(screen.getByRole("navigation", { name: "Menu superior" })).getByRole("button", { name: "Início" }));
    expect(screen.queryByRole("region", { name: "Pendências de assinaturas" })).not.toBeInTheDocument();
  } finally { vi.useRealTimers(); }
});

it("mantém Reserva Alencar só para a conta personalizada e abre pelo atalho", async () => {
  const original = mounted.owner;
  mounted.owner = { ...original, id: "e86425f4-6be3-48d0-9dcd-92b3abe1b634", name: "Lucas" };
  try {
    render(mounted.element);
    const top = within(screen.getByRole("navigation", { name: "Menu superior" }));
    expect(top.getByRole("button", { name: "Reserva Alencar" })).toBeVisible();
    const shortcut = within(document.querySelector(".liquid-shortcuts"));
    fireEvent.click(shortcut.getByRole("button", { name: /^Reserva Alencar/ }));
    expect(screen.getByRole("heading", { level: 1, name: "Reserva Alencar" })).toBeVisible();
    expect(await screen.findByText("Total da Reserva Alencar")).toBeVisible();
  } finally { mounted.owner = original; }
});

it("oferece lançamento retroativo abaixo de parcelar e envia o histórico de crédito", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T15:00:00Z"));
  try {
    database.cards = [{ id: "credit-card", name: "Meu cartão", bank: "Banco", active: true, card_type: "credit", closing_day: 3, due_day: 10 }];
    render(mounted.element);
    const header = within(screen.getByRole("heading", { level: 1 }).closest("header"));
    fireEvent.click(header.getByRole("button", { name: "Nova movimentação", exact: true }));
    const form = within(screen.getByRole("form", { name: "Novo lançamento" }));
    fireEvent.change(form.getByLabelText("Tipo de lançamento"), { target: { value: "credit" } });
    fireEvent.change(await form.findByLabelText("Cartão de crédito"), { target: { value: "credit-card" } });
    fireEvent.change(form.getByLabelText("Descrição"), { target: { value: "Revisão da moto" } });
    fireEvent.change(form.getByLabelText("Valor total"), { target: { value: "158140" } });
    const parcel = form.getByLabelText("Parcelar este valor");
    const retroactive = form.getByLabelText("Lançamento retroativo");
    expect(parcel.closest("label").nextElementSibling).toBe(retroactive.closest("label"));
    fireEvent.click(parcel);
    fireEvent.click(retroactive);
    const save = form.getByRole("button", { name: "Salvar lançamento" });
    expect(save).toBeDisabled();
    fireEvent.change(form.getByLabelText("Quantidade de parcelas"), { target: { value: "10" } });
    fireEvent.change(form.getByLabelText("Data original da compra"), { target: { value: "2026-08-12" } });
    fireEvent.click(form.getByLabelText("Informar a quantidade exata"));
    fireEvent.change(form.getByLabelText("Parcelas já pagas"), { target: { value: "3" } });
    await waitFor(() => expect(form.getByLabelText("Responsável pela dívida")).toHaveValue("holder"));
    fireEvent.click(save);
    await waitFor(() => expect(database.registrations).toHaveLength(1));
    expect(database.registrations[0].p_details).toMatchObject({
      installments: 10, date: "2026-08-12",
      retroactive_history: { mode: "custom", paid_installments: "3" },
    });
    expect(database.writes).toEqual([]);
  } finally { vi.useRealTimers(); }
});
