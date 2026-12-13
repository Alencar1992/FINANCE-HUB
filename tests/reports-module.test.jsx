import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { ReportsModule } from "../src/features/reports/ReportsModule";
import { fetchReportSources } from "../src/features/reports/report-service";

vi.mock("../src/features/reports/report-service", () => ({ fetchReportSources: vi.fn() }));
const sources = { transactions: [
  {
    id: "income-1",
    name: "Salário",
    category: "Receita",
    transaction_date: "2026-09-05",
    transaction_type: "income",
    amount: 5000,
    status: "received",
  },
  {
    id: "expense-1",
    name: 'Mercado "Central", mês',
    category: "Alimentação",
    transaction_date: "2026-09-06",
    transaction_type: "expense",
    amount: 200,
    debit_card_id: "card-1",
    status: "paid",
  },
], obligations: [
  { id: "phone", counterparty_name: "Loja", description: 'iPhone "16E", parcelado', category: "Compras",
    direction: "payable", status: "open", total_amount: 3876.74, remaining_amount: 1384.55,
    paid_installments: 8, installments: 12, installment_amount: 311.52, next_due_date: "2027-01-05" },
  { id: "shared", counterparty_name: "Pessoa", description: "Reembolso", direction: "receivable",
    status: "overdue", remaining_amount: 16, total_amount: 16, next_due_date: "2026-12-10" },
] };

describe("Relatórios", () => {
  const startDownload = vi.fn();

  beforeEach(() => {
    startDownload.mockClear();
    fetchReportSources.mockReset().mockResolvedValue(sources);
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:finance-hub-report"),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
      startDownload(this.isConnected, this.download);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("abre a tela só com saldos em aberto e filtra a pagar ou a receber", async () => {
    render(
      <ErrorBoundary>
        <ReportsModule ownerId="owner" />
      </ErrorBoundary>,
    );

    expect(screen.getByRole("heading", { name: "Relatórios" })).toBeVisible();
    const debt = 'Loja · iPhone "16E", parcelado';
    expect(await screen.findByText(debt)).toBeInTheDocument();
    expect(screen.getAllByText(debt)).toHaveLength(1);
    expect(screen.queryByText("Salário")).not.toBeInTheDocument();
    expect(screen.queryByText('Mercado "Central", mês')).not.toBeInTheDocument();
    expect(screen.queryByText(/Sem data de baixa|Receitas realizadas|Despesas realizadas/)).not.toBeInTheDocument();
    const totals = within(screen.getByRole("region", { name: "Resumo do relatório" }));
    expect(totals.getByText("R$ 1.384,55")).toBeInTheDocument();
    expect(totals.getByText("R$ 16,00")).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "Editar movimentação" })).toHaveLength(0);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Vencimento inicial"), { target: { value: "2027-01-01" } });
    expect(screen.queryByText("Pessoa · Reembolso")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "receivable" } });
    expect(screen.getByText("Pessoa · Reembolso")).toBeVisible();
    expect(screen.queryByText(debt)).not.toBeInTheDocument();
  });

  it("exporta o CSV pelo botão da tela", async () => {
    render(<ReportsModule ownerId="owner" />);
    await screen.findByText(/iPhone/);
    fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "payable" } });
    vi.useFakeTimers();

    fireEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));

    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    expect(startDownload).toHaveBeenCalledWith(true, "finance-hub-pendencias.csv");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    expect(document.querySelector('a[href="blob:finance-hub-report"]')).toBeNull();
    vi.advanceTimersByTime(3000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:finance-hub-report");
    vi.useRealTimers();

    const csvBlob = URL.createObjectURL.mock.calls[0][0];
    const csv = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsText(csvBlob);
    });
    expect(csv).toContain("Nome,Categoria,Data,Tipo,Valor");
    expect(csv).not.toContain("Salário");
    expect(csv).not.toContain("2492.19");
    expect(csv).not.toContain("Reembolso");
    expect(csv).toContain('"Loja · iPhone ""16E"", parcelado","Compras",2027-01-05,out,1384.55');
  });

  it("desabilita o download quando não há movimentações", async () => {
    fetchReportSources.mockResolvedValue({});
    render(<ReportsModule ownerId="owner" />);

    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    expect(await screen.findByText("Nenhuma pendência neste filtro.")).toBeInTheDocument();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("permite tentar novamente sem exportar um relatório incompleto", async () => {
    fetchReportSources.mockRejectedValueOnce(new Error("falha"));
    render(<ReportsModule ownerId="owner" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar");
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText(/iPhone/)).toBeVisible();
  });

  it("não mantém dados da conta anterior enquanto carrega a conta atual", async () => {
    const { rerender } = render(<ReportsModule ownerId="owner-a" />);
    expect(await screen.findByText(/iPhone/)).toBeVisible();
    fetchReportSources.mockImplementationOnce(() => new Promise(() => {}));
    rerender(<ReportsModule ownerId="owner-b" />);
    expect(screen.queryByText(/iPhone/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando relatório");
  });
});
