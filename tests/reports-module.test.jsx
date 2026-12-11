import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { buildMovementsCsv, ReportsModule } from "../src/features/reports/ReportsModule";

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
    name: "Mercado",
    cat: "Alimentação",
    date: "06 set.",
    type: "out",
    value: 200,
    status: "Pago",
  },
];

describe("Relatórios", () => {
  beforeEach(() => {
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:finance-hub-report"),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  it("abre a tela, mostra os lançamentos e não aciona o Error Boundary", () => {
    render(
      <ErrorBoundary>
        <ReportsModule tx={rows} />
      </ErrorBoundary>,
    );

    expect(screen.getByRole("heading", { name: "Relatórios" })).toBeVisible();
    expect(screen.getByText("Salário")).toBeInTheDocument();
    expect(screen.getByText("Mercado")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("separa valores realizados de movimentações e compromissos pendentes", () => {
    render(<ReportsModule tx={[...rows, {
      id: "pending", name: "Aluguel futuro", type: "out", value: 900,
      status: "Pendente", rawStatus: "pending",
    }]} obligations={[
      { id: "ob1", direction: "receivable", description: "Reembolso", remaining_amount: 70, status: "open" },
    ]} />);
    expect(screen.getByText("R$ 4.800,00")).toBeVisible();
    expect(screen.getByText("R$ 900,00")).toBeVisible();
    expect(screen.getByText("R$ 70,00")).toBeVisible();
  });

  it("não exporta uma descrição como fórmula de planilha", () => {
    expect(buildMovementsCsv([{ name: "  =1+1", cat: 'Mercado "Centro", SP', value: 200 }]))
      .toContain(`"'  =1+1","Mercado ""Centro"", SP"`);
  });

  it("filtra pelo mês registrado e não pelo vencimento projetado a partir de hoje", () => {
    render(<ReportsModule tx={[{ ...rows[1], name: "Compra antiga", rawDate: "2026-01-12", effectiveDate: "2026-12-12", isInstallment: true }]} />);
    fireEvent.change(screen.getByLabelText(/Mês/), { target: { value: "2026-01" } });
    expect(screen.getByText("Compra antiga")).toBeVisible();
  });

  it("exporta o CSV pelo botão da tela", async () => {
    render(<ReportsModule tx={rows} />);

    fireEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));

    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    const csvBlob = URL.createObjectURL.mock.calls[0][0];
    const csv = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsText(csvBlob);
    });
    expect(csv).toContain("Nome,Categoria,Data,Tipo,Valor,Status");
    expect(csv).toContain('"Salário","Receita","05 set.","in","5000","Recebido"');
  });
});
