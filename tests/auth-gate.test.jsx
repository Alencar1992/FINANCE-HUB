import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => {
  const profile = { id: "owner-1", name: "Perfil de teste" };
  const ownerQuery = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(), insert: vi.fn(), single: vi.fn() };
  for (const key of ["select", "eq", "insert"]) ownerQuery[key].mockReturnValue(ownerQuery);
  return {
    profile, ownerQuery, onChange: null, from: vi.fn(() => ownerQuery),
    auth: { getSession: vi.fn(), signInWithPassword: vi.fn(), signOut: vi.fn(),
      onAuthStateChange: vi.fn(),
      mfa: { getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: "aal1" } })),
        listFactors: vi.fn(async () => ({ data: { totp: [{ id: "factor", status: "verified" }] } })) },
    },
  };
});
vi.mock("../src/lib/supabase", () => ({ supabase: backend }));
import { AuthGate } from "../src/features/auth/AuthGate";

const account = { id: "owner-1", email: "teste@example.com", is_anonymous: false };
const app = owner => <h2>{owner.name}</h2>;

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  backend.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  backend.auth.onAuthStateChange.mockImplementation(callback => {
    backend.onChange = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  backend.ownerQuery.maybeSingle.mockResolvedValue({ data: backend.profile, error: null });
});

describe("Login do Finance Hub sem MFA obrigatório", () => {
  it("retoma o perfil após login nesta aba sem consultar o autenticador", async () => {
    sessionStorage.setItem("finance-hub-tab-login-v1", account.id);
    backend.auth.getSession.mockResolvedValue({ data: { session: { user: account } }, error: null });
    render(<AuthGate renderApp={app} />);
    expect(await screen.findByRole("heading", { name: "Perfil de teste" })).toBeVisible();
    expect(backend.auth.mfa.getAuthenticatorAssuranceLevel).not.toHaveBeenCalled();
    expect(backend.ownerQuery.eq).toHaveBeenCalledWith("id", "owner-1");
  });

  it("entra diretamente após o e-mail e a senha validarem", async () => {
    backend.auth.signInWithPassword.mockResolvedValue({ data: { user: account, session: { user: account } }, error: null });
    render(<AuthGate renderApp={app} />);
    await screen.findByRole("heading", { name: "Acesse seu Finance Hub" });
    fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: account.email } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "senha-ficticia-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar com segurança" }));
    expect(await screen.findByRole("heading", { name: "Perfil de teste" })).toBeVisible();
    expect(sessionStorage.getItem("finance-hub-tab-login-v1")).toBe(account.id);
  });

  it("mostra a tela de login com a logo animada mesmo se existir sessão salva de uma abertura anterior", async () => {
    backend.auth.getSession.mockResolvedValue({ data: { session: { user: account } }, error: null });
    render(<AuthGate renderApp={app} />);
    expect(await screen.findByRole("heading", { name: "Acesse seu Finance Hub" })).toBeVisible();
    const logo = screen.getByRole("button", { name: "Reproduzir animação da logo Alencar" });
    const art = logo.querySelector(".signature-art");
    fireEvent.click(logo);
    expect(logo.querySelector(".signature-art")).not.toBe(art);
    expect(screen.getByLabelText("E-mail")).toBeEnabled();
    expect(screen.getByLabelText("Senha")).toBeEnabled();
    expect(backend.from).not.toHaveBeenCalled();
    act(() => backend.onChange("SIGNED_IN", { user: account }));
    expect(screen.getByRole("heading", { name: "Acesse seu Finance Hub" })).toBeVisible();
    expect(backend.from).not.toHaveBeenCalled();
    backend.auth.signInWithPassword.mockResolvedValue({ data: null, error: new Error("invalid login") });
    fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: account.email } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "senha-ficticia-errada" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar com segurança" }));
    expect(await screen.findByText("E-mail ou senha inválidos, ou e-mail ainda não confirmado.")).toBeVisible();
    expect(backend.from).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("finance-hub-tab-login-v1")).toBeNull();
    backend.auth.signInWithPassword.mockResolvedValue({ data: { user: account, session: { user: account } }, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Entrar com segurança" }));
    expect(await screen.findByRole("heading", { name: "Perfil de teste" })).toBeVisible();
  });

  it("mantém a conversão de conta legada sem consultar dados privados", async () => {
    backend.auth.getSession.mockResolvedValue({ data: { session: { user: { ...account, is_anonymous: true } } }, error: null });
    render(<AuthGate renderApp={app} />);
    expect(await screen.findByRole("heading", { name: "Proteja sua conta atual" })).toBeVisible();
    expect(backend.from).not.toHaveBeenCalled();
  });

  it("mantém a redefinição de senha prioritária", async () => {
    backend.auth.getSession.mockImplementation(async () => {
      backend.onChange("PASSWORD_RECOVERY", { user: account });
      return { data: { session: { user: account } }, error: null };
    });
    render(<AuthGate renderApp={app} />);
    expect(await screen.findByRole("heading", { name: "Crie uma nova senha" })).toBeVisible();
    await waitFor(() => expect(backend.from).not.toHaveBeenCalled());
  });

  it("não recria o perfil se a consulta falhar", async () => {
    sessionStorage.setItem("finance-hub-tab-login-v1", account.id);
    backend.auth.getSession.mockResolvedValue({ data: { session: { user: account } }, error: null });
    backend.ownerQuery.maybeSingle.mockResolvedValue({ data: null, error: { message: "unavailable" } });
    render(<AuthGate renderApp={app} />);
    expect(await screen.findByRole("heading", { name: "Não foi possível abrir seu perfil" })).toBeVisible();
    expect(backend.ownerQuery.insert).not.toHaveBeenCalled();
  });

  it("cria apenas o próprio perfil de um cadastro novo", async () => {
    sessionStorage.setItem("finance-hub-tab-login-v1", account.id);
    backend.auth.getSession.mockResolvedValue({ data: { session: { user: account } }, error: null });
    backend.ownerQuery.maybeSingle.mockResolvedValue({ data: null, error: null });
    backend.ownerQuery.single.mockResolvedValue({ data: backend.profile, error: null });
    render(<AuthGate renderApp={app} />);
    expect(await screen.findByRole("heading", { name: "Perfil de teste" })).toBeVisible();
    expect(backend.ownerQuery.insert).toHaveBeenCalledWith(expect.objectContaining({ id: account.id }));
  });

  it("oculta dados privados ao terminar a sessão", async () => {
    sessionStorage.setItem("finance-hub-tab-login-v1", account.id);
    backend.auth.getSession.mockResolvedValue({ data: { session: { user: account } }, error: null });
    render(<AuthGate renderApp={app} />);
    expect(await screen.findByRole("heading", { name: "Perfil de teste" })).toBeVisible();
    act(() => backend.onChange("SIGNED_OUT", null));
    expect(screen.getByRole("heading", { name: "Acesse seu Finance Hub" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Perfil de teste" })).not.toBeInTheDocument();
  });

  it("pede login quando outra conta é autenticada em outra aba", async () => {
    sessionStorage.setItem("finance-hub-tab-login-v1", account.id);
    const other = { ...account, id: "owner-2" };
    backend.auth.getSession.mockResolvedValue({ data: { session: { user: account } }, error: null });
    render(<AuthGate renderApp={app} />);
    expect(await screen.findByRole("heading", { name: "Perfil de teste" })).toBeVisible();
    backend.ownerQuery.maybeSingle.mockResolvedValue({ data: { id: other.id, name: "Outro perfil" }, error: null });
    act(() => backend.onChange("SIGNED_IN", { user: other }));
    expect(screen.queryByRole("heading", { name: "Perfil de teste" })).not.toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Acesse seu Finance Hub" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Outro perfil" })).not.toBeInTheDocument();
    expect(sessionStorage.getItem("finance-hub-tab-login-v1")).toBeNull();
  });
});
