import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { ReportsModule } from "../src/features/reports/ReportsModule";

const rows = [
  {
    id: "income-1",
    name: "Salário",
    cat: "Receita",
    date: "05 set.",
    type: "in",
    value: 5000,
    status: "Recebido",
  },
  {
    id: "expense-1",
    name: 'Mercado "Central", mês',
    cat: "Alimentação",
    date: "06 set.",
    type: "out",
    value: 200,
    status: "Pago",
  },
];

describe("Relatórios", () => {
  const startDownload = vi.fn();

  beforeEach(() => {
    startDownload.mockClear();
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

  it("abre a tela, mostra os lançamentos e não aciona o Error Boundary", () => {
    render(
      <ErrorBoundary>
        <ReportsModule tx={rows} />
      </ErrorBoundary>,
    );

    expect(screen.getByRole("heading", { name: "Relatórios" })).toBeVisible();
    expect(screen.getByText("Salário")).toBeInTheDocument();
    expect(screen.getByText('Mercado "Central", mês')).toBeInTheDocument();
    expect(screen.getByText("R$ 4.800,00")).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "Editar movimentação" })).toHaveLength(0);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Despesas" }));
    expect(screen.queryByText("Salário")).not.toBeInTheDocument();
    expect(screen.getByText('Mercado "Central", mês')).toBeInTheDocument();
    expect(screen.getByText("R$ 4.800,00")).toBeInTheDocument();
  });

  it("exporta o CSV pelo botão da tela", async () => {
    vi.useFakeTimers();
    render(<ReportsModule tx={rows} />);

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
    expect(csv).toContain('"Salário","Receita","05 set.",in,5000');
    expect(csv).toContain('"Mercado ""Central"", mês","Alimentação","06 set.",out,200');
  });

  it("desabilita o download quando não há movimentações", () => {
    render(<ReportsModule tx={[]} />);

    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeDisabled();
    expect(screen.getByText("Nenhuma movimentação neste filtro.")).toBeInTheDocument();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});
