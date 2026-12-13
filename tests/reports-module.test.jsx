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

  it("abre a tela, filtra por período e mantém a baixa sem data fora do caixa", async () => {
    render(
      <ErrorBoundary>
        <ReportsModule ownerId="owner" />
      </ErrorBoundary>,
    );

    expect(screen.getByRole("heading", { name: "Relatórios" })).toBeVisible();
    expect(await screen.findByText("Salário")).toBeInTheDocument();
    expect(screen.getByText('Mercado "Central", mês')).toBeInTheDocument();
    const totals = within(screen.getByRole("region", { name: "Resumo do relatório" }));
    expect(totals.getByText("-R$ 200,00")).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "Editar movimentação" })).toHaveLength(0);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Data inicial"), { target: { value: "2026-09-01" } });
    expect(screen.queryByText("Salário")).not.toBeInTheDocument();
    expect(screen.getByText('Mercado "Central", mês')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "undated" } });
    expect(screen.getByText("Salário")).toBeVisible();
    expect(screen.queryByText('Mercado "Central", mês')).not.toBeInTheDocument();
  });

  it("exporta o CSV pelo botão da tela", async () => {
    render(<ReportsModule ownerId="owner" />);
    await screen.findByText("Salário");
    fireEvent.change(screen.getByLabelText("Origem"), { target: { value: "debit_card" } });
    vi.useFakeTimers();

    fireEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));

    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    expect(startDownload).toHaveBeenCalledWith(true, "finance-hub.csv");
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
    expect(csv).toContain('"Mercado ""Central"", mês","Alimentação",2026-09-06,out,200.00');
  });

  it("desabilita o download quando não há movimentações", async () => {
    fetchReportSources.mockResolvedValue({});
    render(<ReportsModule ownerId="owner" />);

    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    expect(await screen.findByText("Nenhuma movimentação neste filtro.")).toBeInTheDocument();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("permite tentar novamente sem exportar um relatório incompleto", async () => {
    fetchReportSources.mockRejectedValueOnce(new Error("falha"));
    render(<ReportsModule ownerId="owner" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar");
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("Salário")).toBeVisible();
  });

  it("não mantém dados da conta anterior enquanto carrega a conta atual", async () => {
    const { rerender } = render(<ReportsModule ownerId="owner-a" />);
    expect(await screen.findByText("Salário")).toBeVisible();
    fetchReportSources.mockImplementationOnce(() => new Promise(() => {}));
    rerender(<ReportsModule ownerId="owner-b" />);
    expect(screen.queryByText("Salário")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando relatório");
  });
});
