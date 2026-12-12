import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DebtPeopleProvider, DebtPersonField, ManageDebtPeople } from "../src/features/debts/DebtPeople";

const db = vi.hoisted(() => ({ people: [] }));
vi.mock("../src/lib/supabase", () => ({
  supabase: { from: () => {
    let payload, target, mode;
    const query = {
      select: () => query,
      eq: (column, value) => { if (column === "id") target = value; return query; },
      insert: value => { payload = value; mode = "insert"; return query; },
      update: value => { payload = value; mode = "update"; return query; },
      then: resolve => {
        for (const row of payload) db.people.push({ ...row, active: true, id: `person-${db.people.length + 1}` });
        return Promise.resolve({ error: null }).then(resolve);
      },
      order: () => Promise.resolve({ data: db.people.map(person => ({ ...person })), error: null }),
      single: async () => {
        if (mode === "insert") {
          const person = { ...payload, active: true, id: `person-${db.people.length + 1}` };
          db.people.push(person);
          return { data: person, error: null };
        }
        const person = db.people.find(entry => entry.id === target);
        Object.assign(person, payload);
        return { data: { id: person.id }, error: null };
      },
    };
    return query;
  } },
}));

beforeEach(() => { db.people = [{ id: "person-1", name: "Pessoa inicial", active: true, is_default: true }]; });

it("seleciona o padrão e permite cadastrar outra pessoa pelo campo Outros", async () => {
  render(<DebtPeopleProvider ownerId="owner-test"><DebtPersonField /></DebtPeopleProvider>);
  const selector = screen.getByLabelText("Responsável pela dívida");
  await waitFor(() => expect(selector).toHaveDisplayValue("Pessoa inicial"));
  fireEvent.change(selector, { target: { value: "other" } });
  fireEvent.change(screen.getByLabelText("Nome da nova pessoa"), { target: { value: "Pessoa nova" } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar à lista" }));
  await waitFor(() => expect(selector).toHaveDisplayValue("Pessoa nova"));
});

it("permite cadastrar os nomes iniciais em lote sem duplicar nomes já existentes", async () => {
  render(<DebtPeopleProvider ownerId="owner-test"><div><ManageDebtPeople /><DebtPersonField /></div></DebtPeopleProvider>);
  fireEvent.click(screen.getByText("Gerenciar pessoas"));
  await screen.findByRole("button", { name: "Editar" });
  fireEvent.change(screen.getByLabelText("Nomes para adicionar em lote"), { target: { value: "  PESSOA inicial  \nPessoa nova\nPessoa extra\nPessoa nova" } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar lista" }));
  expect(await screen.findByRole("option", { name: "Pessoa nova" })).toBeInTheDocument();
  expect(screen.getByRole("option", { name: "Pessoa extra" })).toBeInTheDocument();
  expect(screen.getAllByRole("option", { name: "Pessoa inicial" })).toHaveLength(1);
  expect(screen.getByLabelText("Responsável pela dívida")).toHaveDisplayValue("Pessoa inicial");
});
