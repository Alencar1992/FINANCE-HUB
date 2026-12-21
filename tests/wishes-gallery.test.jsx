import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { WishesModule } from "../src/features/wishes/WishesModule";
import { fetchWishes, saveWish, confirmWishPurchase, reserveWishOnNext } from "../src/features/wishes/wish-service";

vi.mock("../src/features/wishes/wish-service", () => ({ fetchWishes: vi.fn(), saveWish: vi.fn(), confirmWishPurchase: vi.fn(), repayWish: vi.fn(), reserveWishOnNext: vi.fn() }));
vi.mock("../src/features/deliveries/delivery-service", () => ({ fetchDeliveryDays: vi.fn().mockResolvedValue([]) }));
vi.mock("../src/lib/supabase", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: async () => ({ data: [{ id: "next", delivery_account_since: "2026-12-01", name: "Next", card_type: "debit" }], error: null }) }) }) }) }) } }));

const planned = { id: "wish-a", description: "Capacete Norisk", estimated_amount: 759.9, next_reserved: 0, image_url: "https://example.org/capacete.jpg", gift_recipient: "Pri", store_name: "Loja Centro", product_url: "https://example.org/capacete" };
const bought = { id: "wish-b", description: "Controle Xbox", estimated_amount: 560, purchase_amount: 520, payment_method: "pix", funding_source: "cash", purchase_date: "2026-12-20", expense: { amount: 520, status: "paid" } };
let records;
beforeEach(() => {
  records = [planned, bought];
  fetchWishes.mockImplementation(async () => records);
  saveWish.mockResolvedValue("new-wish");
  confirmWishPurchase.mockResolvedValue(undefined);
});

async function openPage() {
  render(<WishesModule ownerId="owner" notify={vi.fn()} onOpenCards={vi.fn()} />);
  await screen.findByRole("heading", { name: planned.description });
}

it("começa com desejos ativos, foto e detalhes; apresenta histórico em Conquistado", async () => {
  await openPage();
  expect(screen.getByText("Quantidade de desejos")).toBeVisible();
  expect(screen.getByText("Total dos desejos")).toBeVisible();
  expect(screen.getByText(/R\$\s*759,90/)).toBeVisible();
  expect(screen.queryByText(bought.description)).not.toBeInTheDocument();
  expect(screen.getByRole("img", { name: planned.description })).toHaveAttribute("src", planned.image_url);
  expect(screen.queryByText("Loja Centro")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /detalhes.*capacete/i }));
  expect(screen.getByText("Loja Centro")).toBeVisible();
  expect(screen.getByText("Pri")).toBeVisible();
  expect(screen.getByRole("link", { name: /abrir produto/i })).toHaveAttribute("href", planned.product_url);
  fireEvent.click(screen.getByRole("button", { name: /conquistado/i }));
  expect(screen.getByRole("heading", { name: bought.description })).toBeVisible();
  expect(screen.queryByRole("heading", { name: planned.description })).not.toBeInTheDocument();
  expect(screen.getByText(/R\$\s*520,00/)).toBeVisible();
  expect(screen.getByText("20/12/2026")).toBeVisible();
  expect(screen.getByText("Pix")).toBeVisible();
});

it("exibe alternativa quando a imagem falha", async () => {
  await openPage();
  fireEvent.error(screen.getByRole("img", { name: planned.description }));
  expect(screen.getByText("Sem foto")).toBeVisible();
});

it("permite cadastrar presente e mantém o destinatário fora do responsável financeiro", async () => {
  await openPage();
  fireEvent.click(screen.getByRole("button", { name: "Novo desejo" }));
  const form = screen.getByRole("form", { name: "Cadastrar desejo" });
  expect(within(form).queryByLabelText(/destinatário/i)).not.toBeInTheDocument();
  fireEvent.click(within(form).getByLabelText(/é presente/i));
  fireEvent.change(within(form).getByLabelText(/destinatário/i), { target: { value: "Ana" } });
  fireEvent.change(within(form).getByLabelText(/o que você quer comprar/i), { target: { value: "Livro" } });
  fireEvent.change(within(form).getByLabelText(/valor estimado/i), { target: { value: "4200" } });
  fireEvent.change(within(form).getByLabelText(/loja física/i), { target: { value: "Livraria" } });
  fireEvent.submit(form);
  await waitFor(() => expect(saveWish).toHaveBeenCalledWith("owner", expect.any(String), expect.objectContaining({ gift_recipient: "Ana", store_name: "Livraria", estimated_amount: 42 }), undefined));
});

it("usa a foto de um link direto e não salva destinatário desmarcado", async () => {
  await openPage();
  fireEvent.click(screen.getByRole("button", { name: /detalhes.*capacete/i }));
  fireEvent.click(screen.getByRole("button", { name: "Editar" }));
  const form = screen.getByRole("form", { name: "Cadastrar desejo" });
  expect(within(form).getByLabelText(/destinatário/i)).toHaveValue("Pri");
  fireEvent.click(within(form).getByLabelText(/é presente/i));
  expect(within(form).queryByLabelText(/destinatário/i)).not.toBeInTheDocument();
  fireEvent.change(within(form).getByLabelText(/link do produto/i), { target: { value: "https://example.org/nova-foto.png" } });
  fireEvent.click(within(form).getByRole("button", { name: "Foto do link" }));
  await waitFor(() => expect(within(form).getByLabelText(/link direto da foto/i)).toHaveValue("https://example.org/nova-foto.png"));
  fireEvent.submit(form);
  await waitFor(() => expect(saveWish).toHaveBeenCalledWith("owner", planned.id, expect.objectContaining({ image_url: "https://example.org/nova-foto.png", gift_recipient: null }), true));
});

it("não reaproveita o formulário de reserva ao mudar de desejo", async () => {
  records = [planned, { ...planned, id: "wish-c", description: "Outro produto" }, bought];
  await openPage();
  fireEvent.click(screen.getByRole("button", { name: /detalhes.*capacete/i }));
  fireEvent.click(screen.getByLabelText(/usar dinheiro da conta next/i));
  const draft = screen.getByRole("form", { name: /reservar na next para capacete/i });
  fireEvent.change(within(draft).getByLabelText(/valor a reservar/i), { target: { value: "12000" } });
  fireEvent.click(screen.getByRole("button", { name: /detalhes.*outro produto/i }));
  expect(screen.queryByRole("form", { name: /reservar na next para outro produto/i })).not.toBeInTheDocument();
  expect(screen.getByLabelText(/usar dinheiro da conta next/i)).not.toBeChecked();
  expect(reserveWishOnNext).not.toHaveBeenCalled();
});

it("descarta os resultados da busca quando o nome é alterado", async () => {
  const external = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, json: async () => ({ query: { pages: { 1: { title: "File:Foto anterior.jpg", imageinfo: [{ url: "https://example.org/a.jpg", descriptionurl: "https://example.org/origem", mime: "image/jpeg" }] } } } }) });
  try {
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "Novo desejo" }));
    const form = screen.getByRole("form", { name: "Cadastrar desejo" });
    const field = within(form).getByLabelText(/o que você quer comprar/i);
    fireEvent.change(field, { target: { value: "Capacete" } });
    fireEvent.click(within(form).getByRole("button", { name: "Buscar foto" }));
    expect(await within(form).findByRole("button", { name: /foto anterior/i })).toBeVisible();
    fireEvent.change(field, { target: { value: "Controle" } });
    expect(within(form).queryByRole("button", { name: /foto anterior/i })).not.toBeInTheDocument();
  } finally { external.mockRestore(); }
});

it("não move uma compra que falhou; após confirmar mostra exclusivamente nas conquistas", async () => {
  await openPage();
  fireEvent.click(screen.getByRole("button", { name: /detalhes.*capacete/i }));
  fireEvent.click(screen.getByRole("button", { name: "Registrar compra" }));
  const form = screen.getByRole("form", { name: "Registrar compra do desejo" });
  confirmWishPurchase.mockRejectedValueOnce(new Error("Saldo insuficiente"));
  fireEvent.submit(form);
  expect(await screen.findByText("Saldo insuficiente")).toBeVisible();
  expect(within(screen.getByRole("article")).getByRole("heading", { name: planned.description })).toBeVisible();
  confirmWishPurchase.mockImplementationOnce(async () => { records = [{ ...planned, payment_method: "pix", purchase_amount: 700, purchase_date: "2026-12-21", expense: { amount: 700 } }, bought]; });
  fireEvent.submit(form);
  await waitFor(() => expect(screen.queryByRole("heading", { name: planned.description })).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: /conquistado/i }));
  expect(screen.getByRole("heading", { name: planned.description })).toBeVisible();
  expect(screen.getByText(/R\$\s*700,00/)).toBeVisible();
});
