import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const mounted = vi.hoisted(() => ({ element: null }));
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
    from: () => {
      const query = {};
      for (const name of ["select", "eq", "in", "is", "lte", "limit", "order"]) query[name] = () => query;
      query.maybeSingle = async () => ({ data: null, error: null });
      query.then = resolve => Promise.resolve({ data: [], count: 0, error: null }).then(resolve);
      return query;
    },
  },
}));

import "../src/main";

it("não oferece Calendário no menu compartilhado entre desktop e Mais no celular", async () => {
  render(mounted.element);

  const desktop = within(screen.getByRole("complementary"));
  expect(desktop.queryByRole("button", { name: "Calendário" })).not.toBeInTheDocument();
  expect(desktop.getByRole("button", { name: "Relatórios" })).toBeInTheDocument();
  expect(desktop.getByRole("button", { name: "Eliminar despesas" })).toBeInTheDocument();

  const mobile = within(screen.getByRole("navigation", { name: "Navegação principal no celular" }));
  fireEvent.click(mobile.getByRole("button", { name: "Mais" }));
  expect(screen.getByRole("complementary")).toHaveClass("open");
  expect(desktop.queryByRole("button", { name: "Calendário" })).not.toBeInTheDocument();
  fireEvent.click(desktop.getByRole("button", { name: "Relatórios" }));
  expect(await screen.findByRole("button", { name: "Exportar CSV" })).toBeInTheDocument();
  expect(screen.getByRole("complementary")).not.toHaveClass("open");
});
