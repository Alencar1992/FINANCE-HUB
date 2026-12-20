import { beforeEach, describe, expect, it, vi } from "vitest";

const { supabaseMock } = vi.hoisted(() => ({
  supabaseMock: {
    from: vi.fn(),
    rpc: vi.fn(),
  },
}));

vi.mock("../src/lib/supabase", () => ({ supabase: supabaseMock }));

import {
  fetchLinkedMovements,
  fetchMovementSource,
  insertManualMovement,
  settleManualObligation,
  removeFinancialMovement,
  updateFinancialMovement,
} from "../src/features/movements/movements-service";

function queryResult(result = { data: [], error: null }) {
  const query = {};
  for (const method of ["select", "eq", "neq", "upsert", "update", "in", "order", "range"]) {
    query[method] = vi.fn(() => query);
  }
  query.single = vi.fn(() => Promise.resolve(result));
  query.maybeSingle = query.single;
  query.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return query;
}

describe("serviço de movimentações", () => {
  beforeEach(() => vi.resetAllMocks());

  it("reenvia pelo mesmo ID sem sobrescrever lançamento existente", async () => {
    const inserted = queryResult({ data: null, error: null });
    const existing = queryResult({ data: { id: "attempt", total_amount: 10, direction: "payable" }, error: null });
    supabaseMock.from.mockReturnValueOnce(inserted).mockReturnValueOnce(existing);
    await expect(insertManualMovement("obligation", "owner", "attempt", { total_amount: 10, direction: "payable" })).resolves.toMatchObject({ error: null });
    expect(inserted.upsert).toHaveBeenCalledWith(expect.objectContaining({ id: "attempt", owner_id: "owner" }), { onConflict: "id", ignoreDuplicates: true });
    expect(existing.eq).toHaveBeenCalledWith("owner_id", "owner");
  });

  it("quita exatamente o saldo final e usa o contador anterior para não dar duas baixas", async () => {
    const request = queryResult({ data: { id: "debt" }, error: null });
    supabaseMock.from.mockReturnValueOnce(request);
    await settleManualObligation("owner", { id: "debt", status: "open", paid_installments: 2, installments: 3, remaining_amount: 33.34, installment_amount: 33.33, updated_at: "2026-12-12" });
    expect(request.update).toHaveBeenCalledWith(expect.objectContaining({ paid_installments: 3, remaining_amount: 0, status: "paid" }));
    expect(request.eq).toHaveBeenCalledWith("paid_installments", 2);
    expect(request.eq).toHaveBeenCalledWith("updated_at", "2026-12-12");
    expect(request.eq).toHaveBeenCalledWith("owner_id", "owner");
  });

  it("recusa operações sem proprietário autenticado", () => {
    expect(() => fetchLinkedMovements()).toThrow("owner_id é obrigatório");
    expect(() =>
      updateFinancialMovement(null, "transaction", "tx-1", {}),
    ).toThrow("owner_id é obrigatório");
    expect(supabaseMock.from).not.toHaveBeenCalled();
    expect(supabaseMock.rpc).not.toHaveBeenCalled();
  });

  it("carrega todas as origens vinculadas limitadas ao proprietário", async () => {
    const obligations = queryResult({ data: [{ id: "o-1" }], error: null });
    const purchases = queryResult({ data: [{ id: "p-1" }], error: null });
    const charges = queryResult({ data: [{ id: "s-1" }], error: null });
    supabaseMock.from
      .mockReturnValueOnce(obligations)
      .mockReturnValueOnce(purchases)
      .mockReturnValueOnce(charges);

    await expect(fetchLinkedMovements("owner-1")).resolves.toEqual([
      { data: [{ id: "o-1" }], error: null },
      { data: [{ id: "p-1" }], error: null },
      { data: [{ id: "s-1" }], error: null },
    ]);

    expect(supabaseMock.from.mock.calls.map(([table]) => table)).toEqual([
      "obligations",
      "card_purchases",
      "subscription_charges",
    ]);
    for (const query of [obligations, purchases, charges]) {
      expect(query.eq).toHaveBeenCalledWith("owner_id", "owner-1");
    }
    expect(charges.select).toHaveBeenCalledWith("*,subscriptions!subscription_charge_owner(name)");
    expect(purchases.range).toHaveBeenCalledWith(0, 499);
  });

  it("busca compras além da primeira página e isola uma falha das assinaturas", async () => {
    const purchases = queryResult();
    const charges = queryResult({ data: null, error: { code: "PGRST201" } });
    purchases.range.mockResolvedValueOnce({
      data: Array.from({ length: 500 }, (_, index) => ({ id: `card-${index}` })), error: null,
    }).mockResolvedValueOnce({ data: [{ id: "card-500" }], error: null });
    const sources = { obligations: queryResult(), card_purchases: purchases, subscription_charges: charges };
    supabaseMock.from.mockImplementation(table => sources[table]);

    const [, credit, subscriptions] = await fetchLinkedMovements("owner-1");
    expect(credit.data).toHaveLength(501);
    expect(purchases.range).toHaveBeenLastCalledWith(500, 999);
    expect(subscriptions.error.code).toBe("PGRST201");
  });

  it.each([
    ["transaction", "transactions", "*"],
    ["obligation", "obligations", "*"],
    ["card_purchase", "card_purchases", "*,cards(name,bank)"],
    [
      "subscription_charge",
      "subscription_charges",
      "*,subscriptions!subscription_charge_owner(name)",
    ],
  ])(
    "abre %s na tabela correta e mantém o filtro de proprietário",
    async (sourceType, table, select) => {
      const query = queryResult({ data: { id: "source-1" }, error: null });
      supabaseMock.from.mockReturnValue(query);

      await fetchMovementSource("owner-2", sourceType, "source-1");

      expect(supabaseMock.from).toHaveBeenCalledWith(table);
      expect(query.select).toHaveBeenCalledWith(select);
      expect(query.eq).toHaveBeenCalledWith("id", "source-1");
      expect(query.eq).toHaveBeenCalledWith("owner_id", "owner-2");
      expect(query.single).toHaveBeenCalled();
    },
  );

  it("preserva o contrato transacional do RPC de atualização", async () => {
    supabaseMock.rpc.mockResolvedValue({ data: { status: "updated" }, error: null });
    const payload = { total_amount: 125.9, status: "paid" };

    await updateFinancialMovement(
      "owner-3",
      "card_purchase",
      "purchase-1",
      payload,
    );

    expect(supabaseMock.rpc).toHaveBeenCalledWith("update_financial_movement", {
      p_owner_id: "owner-3",
      p_source_type: "card_purchase",
      p_source_id: "purchase-1",
      p_payload: payload,
    });
  });

  it("preserva o contrato idempotente do RPC de exclusão", async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: { status: "already_removed" },
      error: null,
    });

    await removeFinancialMovement(
      "owner-4",
      "subscription_charge",
      "charge-1",
    );

    expect(supabaseMock.rpc).toHaveBeenCalledWith("remove_financial_movement", {
      p_owner_id: "owner-4",
      p_source_type: "subscription_charge",
      p_source_id: "charge-1",
    });
  });

  it("recusa uma origem desconhecida antes de consultar o banco", () => {
    expect(() => fetchMovementSource("owner-5", "unknown", "item-1")).toThrow(
      "origem financeira inválida",
    );
    expect(supabaseMock.from).not.toHaveBeenCalled();
  });
});
