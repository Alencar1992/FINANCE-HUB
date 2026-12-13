import { beforeEach, expect, it, vi } from "vitest";
import { insertManualMovement, settleManualObligation } from "../src/features/movements/movements-service";

const db = vi.hoisted(() => ({ write: null, filters: [], prior: null }));
vi.mock("../src/lib/supabase", () => ({
  supabase: { from: table => {
    let write;
    const query = {
      update: row => { write = true; db.write = { table, row }; return query; },
      upsert: () => query,
      select: () => query,
      eq: (key, value) => { db.filters.push([key, value]); return query; },
      in: () => query,
      maybeSingle: async () => ({ data: write ? { id: "debt" } : db.filters.length ? db.prior : null, error: null }),
    };
    return query;
  } },
}));

beforeEach(() => { db.write = null; db.filters = []; db.prior = null; });

it("mantém em atraso a próxima parcela retroativa quando ela também já venceu", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2027, 2, 31, 12));
  try {
    await settleManualObligation("owner", {
      id: "debt", status: "overdue", next_due_date: "2027-01-31", due_day_anchor: 31,
      installments: 14, paid_installments: 6, installment_amount: 200, remaining_amount: 1600.01,
      updated_at: "2027-03-31T08:00:00Z",
    });
    expect(db.write).toMatchObject({ table: "obligations", row: {
      paid_installments: 7, remaining_amount: 1400.01, status: "overdue",
    } });
    expect(db.write.row).not.toHaveProperty("next_due_date");
    expect(db.filters).toEqual([["owner_id", "owner"], ["id", "debt"], ["paid_installments", 6], ["updated_at", "2027-03-31T08:00:00Z"]]);
  } finally {
    vi.useRealTimers();
  }
});

it("só recupera a tentativa anterior se o progresso e o saldo forem iguais", async () => {
  const row = { direction: "payable", status: "overdue", paid_installments: 6, total_amount: 2800.01,
    remaining_amount: 1600.01, next_due_date: "2026-12-10", due_day_anchor: 10 };
  db.prior = { ...row, id: "debt" };
  expect(await insertManualMovement("obligation", "owner", "debt", row)).toEqual({ data: { id: "debt" }, error: null });
  db.filters = [];
  expect(await insertManualMovement("obligation", "owner", "debt", { ...row, paid_installments: 5 }))
    .toMatchObject({ data: null, error: { code: "ATTEMPT_CONFLICT" } });
});
