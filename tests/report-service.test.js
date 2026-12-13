import { expect, it, vi } from "vitest";
import { fetchReportSources } from "../src/features/reports/report-service";

it("consulta todas as fontes por proprietário e não perde a página seguinte", async () => {
  const calls = [];
  const client = { from: table => {
    let owner = null, ordering = null, columns = null;
    const q = {
      select(value) { columns = value; return q; },
      eq(key, value) { owner = [key, value]; return q; },
      order(key) { ordering = key; return q; },
      range(from, to) {
        calls.push({ table, owner, ordering, columns, from, to });
        return Promise.resolve({ data: table !== "transactions" ? [] : from === 0
          ? Array.from({ length: 500 }, (_, id) => ({ id }))
          : [{ id: 500 }] });
      },
    };
    return q;
  } };
  const data = await fetchReportSources("owner", client);
  expect(data.transactions).toHaveLength(501);
  expect(new Set(calls.map(c => c.table))).toEqual(new Set(["transactions", "obligations", "card_purchases", "subscription_charges", "custom_module_entries"]));
  expect(calls.every(c => c.owner[0] === "owner_id" && c.owner[1] === "owner" && c.ordering === "id" && c.columns !== "*")).toBe(true);
});

it("não entrega um relatório parcial se o vínculo das funções não pôde ser carregado", async () => {
  const from = vi.fn(table => {
    const q = { select: () => q, eq: () => q, order: () => q, range: () => Promise.resolve(table === "custom_module_entries"
      ? { error: new Error("falha de rede") } : { data: [] }) };
    return q;
  });
  await expect(fetchReportSources("owner", { from })).rejects.toThrow("falha de rede");
});
