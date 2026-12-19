import { useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { APP_URL, authErrorPt } from "./auth-utils";
import { AnimatedAlencarBrand, LiquidBrand } from "../appearance/LiquidBrand";

// A saved Supabase session is not proof of a password entry in a newly opened tab.
const TAB_LOGIN_KEY = "finance-hub-tab-login-v1";
function readTabLogin() {
  try { return sessionStorage.getItem(TAB_LOGIN_KEY); }
  catch { return null; }
}
function writeTabLogin(userId) {
  try {
    if (userId) sessionStorage.setItem(TAB_LOGIN_KEY, userId);
    else sessionStorage.removeItem(TAB_LOGIN_KEY);
  } catch { /* No storage: require login again on reload. */ }
}

function AuthCard({ title, text, error, message, children }) {
  return (
    <div className="onboarding">
      <div className="onboard-brand"><AnimatedAlencarBrand /></div>
      <div className="onboard-card">
        <div className="onboard-icon"><ShieldCheck /></div>
        <h1>{title}</h1>
        <p>{text}</p>
        {error && <div className="form-error">{error}</div>}
        {message && <div className="form-success">{message}</div>}
        {children}
      </div>
    </div>
  );
}

export function AuthGate({ renderApp }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [owner, setOwner] = useState(null);
  const [verifiedTabUser, setVerifiedTabUser] = useState(readTabLogin);
  const verifiedTabRef = useRef(verifiedTabUser);
  const [error, setError] = useState("");
  const [mode, setMode] = useState("login");
  const [message, setMessage] = useState("");
  const [profileError, setProfileError] = useState(false);
  const [pendingEmail, setPendingEmail] = useState("");
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [recoveryDone, setRecoveryDone] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const authBusyRef = useRef(false);
  const recoveryRef = useRef(false);

  function rememberTabLogin(userId) {
    verifiedTabRef.current = userId;
    writeTabLogin(userId);
    setVerifiedTabUser(userId);
  }

  useEffect(() => {
    let active = true;
    function clearForOtherUser(id) {
      if (verifiedTabRef.current !== id) {
        verifiedTabRef.current = null;
        writeTabLogin(null);
        setVerifiedTabUser(null);
      }
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        active = false;
        recoveryRef.current = true;
        clearForOtherUser(null);
        setOwner(null);
        setProfileError(false);
        setUser(session?.user || null);
        setPasswordRecovery(true);
        setLoading(false);
      } else if (event === "SIGNED_IN" && session?.user && !recoveryRef.current) {
        active = false;
        clearForOtherUser(session.user.id);
        setUser(previous => previous?.id === session.user.id
          && previous.is_anonymous === session.user.is_anonymous ? previous : session.user);
        setProfileError(false);
        setLoading(false);
      } else if (event === "SIGNED_OUT") {
        active = false;
        recoveryRef.current = false;
        clearForOtherUser(null);
        setUser(null);
        setOwner(null);
        setProfileError(false);
        setPasswordRecovery(false);
        setRecoveryDone(false);
        setMessage("");
        setError("");
        setMode("login");
        setLoading(false);
      }
    });
    (async () => {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (!active || recoveryRef.current) return;
        if (sessionError) throw sessionError;
        clearForOtherUser(session?.user?.id ?? null);
        setUser(session?.user ?? null);
      } catch {
        if (active && !recoveryRef.current) {
          clearForOtherUser(null);
          setError("Não foi possível consultar sua sessão. Tente entrar novamente.");
        }
      } finally {
        if (active && !recoveryRef.current) setLoading(false);
      }
    })();
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!user || user.is_anonymous || verifiedTabUser !== user.id || passwordRecovery || recoveryRef.current) return;
    let active = true;
    const id = user.id;
    const getOwner = () => supabase.from("owners").select("*").eq("id", id).maybeSingle();
    async function loadOwner() {
      const { data, error: ownerError } = await getOwner();
      if (!active || recoveryRef.current) return;
      if (ownerError) throw ownerError;
      if (data) return data;
      const name = String(user.user_metadata?.name || user.email?.split("@")[0] || "Cliente").trim() || "Cliente";
      const created = await supabase.from("owners").insert({ id, name, profile_color: "#6445ed" }).select().single();
      if (created.error?.code === "23505") {
        const existing = await getOwner();
        if (existing.error || !existing.data) throw existing.error || created.error;
        return existing.data;
      }
      if (created.error || !created.data) throw created.error || new Error("Perfil indisponível.");
      return created.data;
    }
    loadOwner().then(profile => {
      if (active && !recoveryRef.current && profile) setOwner(profile);
    }, () => {
      if (active && !recoveryRef.current) setProfileError(true);
    });
    return () => { active = false; };
  }, [user, verifiedTabUser, passwordRecovery]);

  async function register(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: form.get("email"),
      password: form.get("password"),
      options: { data: { name: form.get("name").trim() }, emailRedirectTo: APP_URL },
    });
    if (signUpError) {
      setError(authErrorPt(signUpError, "Não foi possível criar a conta."));
      return;
    }
    if (!data.session) {
      setMessage("Cadastro criado. Confirme o e-mail e depois faça login.");
      setMode("login");
      return;
    }
    rememberTabLogin(data.user.id);
    setUser(data.user);
  }

  async function migrateAnonymous(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    setError("");
    setPendingEmail(email);
    const { error: updateError } = await supabase.auth.updateUser(
      { email, password: form.get("password"), data: { name: form.get("name").trim() } },
      { emailRedirectTo: APP_URL },
    );
    if (updateError) {
      if (updateError.message.toLowerCase().includes("different from the old password")) {
        setMessage("A senha já foi salva na tentativa anterior. Reenvie a confirmação para concluir.");
        return;
      }
      setError(authErrorPt(updateError, "Não foi possível proteger a conta."));
      return;
    }
    localStorage.setItem("finance-hub-permanent", "true");
    setMessage("Conta protegida. Confirme o e-mail e depois entre com seu e-mail e senha.");
  }

  async function resendConfirmation() {
    if (!pendingEmail) {
      setError("Informe o e-mail usado no cadastro.");
      return;
    }
    setError("");
    const { error: resendError } = await supabase.auth.resend({
      type: "email_change",
      email: pendingEmail,
      options: { emailRedirectTo: APP_URL },
    });
    if (resendError) {
      setError(authErrorPt(resendError, "Não foi possível reenviar a confirmação."));
      return;
    }
    setMessage("Novo e-mail enviado com o endereço correto. Use somente o link mais recente.");
  }

  async function signIn(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: form.get("email"),
      password: form.get("password"),
    });
    if (signInError || !data?.session || !data.user) {
      setError("E-mail ou senha inválidos, ou e-mail ainda não confirmado.");
      return;
    }
    rememberTabLogin(data.user.id);
    setUser(data.user);
  }

  async function requestPasswordReset(event) {
    event.preventDefault();
    if (authBusyRef.current) return;
    const email = recoveryEmail.trim();
    setError("");
    setMessage("");
    authBusyRef.current = true;
    setAuthBusy(true);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: APP_URL });
    authBusyRef.current = false;
    setAuthBusy(false);
    if (resetError) {
      setError(authErrorPt(resetError, "Não foi possível enviar o link de recuperação."));
      return;
    }
    setMessage("Se houver uma conta com esse e-mail, enviaremos um link seguro para redefinir a senha.");
  }

  async function resendSignupConfirmation() {
    if (authBusyRef.current || !recoveryEmail.trim()) return;
    setError("");
    setMessage("");
    authBusyRef.current = true;
    setAuthBusy(true);
    const { error: resendError } = await supabase.auth.resend({
      type: "signup",
      email: recoveryEmail.trim(),
      options: { emailRedirectTo: APP_URL },
    });
    authBusyRef.current = false;
    setAuthBusy(false);
    if (resendError) {
      setError(authErrorPt(resendError, "Não foi possível reenviar a confirmação."));
      return;
    }
    setMessage("Se o cadastro estiver aguardando confirmação, enviaremos um novo link para o e-mail informado.");
  }

  async function updateRecoveredPassword(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    const confirmation = String(form.get("confirmation"));
    setError("");
    if (password !== confirmation) {
      setError("As senhas informadas não são iguais.");
      return;
    }
    const { error: passwordError } = await supabase.auth.updateUser({ password });
    if (passwordError) {
      setError(authErrorPt(passwordError, "Não foi possível salvar a nova senha."));
      return;
    }
    setRecoveryDone(true);
    setMessage("Senha alterada com sucesso. Agora você já pode voltar ao login.");
  }

  if (loading) {
    return (
      <div className="boot">
        <LiquidBrand />
        <p>Preparando seu Finance Hub…</p>
      </div>
    );
  }
  if (passwordRecovery) {
    return (
      <AuthCard title="Crie uma nova senha" text="Use uma senha forte e diferente das anteriores." error={error} message={message}>
        {recoveryDone ? (
          <button className="primary submit" onClick={async () => { await supabase.auth.signOut(); location.href = APP_URL; }}>
            Voltar para o login
          </button>
        ) : (
          <form onSubmit={updateRecoveredPassword}>
            <label>Nova senha<input name="password" type="password" minLength="10" required autoComplete="new-password" /></label>
            <label>Confirmar nova senha<input name="confirmation" type="password" minLength="10" required autoComplete="new-password" /></label>
            <button className="primary submit">Salvar nova senha</button>
          </form>
        )}
      </AuthCard>
    );
  }
  if (user?.is_anonymous) {
    return (
      <AuthCard title="Proteja sua conta atual" text="Seus dados existentes serão preservados. Cadastre e-mail e senha para converter este acesso em uma conta recuperável." error={error} message={message}>
        <form onSubmit={migrateAnonymous}>
          <label>Seu nome<input name="name" required minLength="2" defaultValue={user.user_metadata?.name || "Alencar"} /></label>
          <label>E-mail<input name="email" type="email" required onChange={(event) => setPendingEmail(event.target.value)} /></label>
          <label>Senha forte<input name="password" type="password" minLength="10" required autoComplete="new-password" /></label>
          <button className="primary submit">Proteger meus dados</button>
        </form>
        {message && <button className="auth-switch" onClick={resendConfirmation}>Reenviar confirmação</button>}
        <button className="auth-switch" onClick={async () => { await supabase.auth.signOut(); location.reload(); }}>
          Já confirmei o e-mail — ir para login
        </button>
      </AuthCard>
    );
  }
  if (user && verifiedTabUser === user.id && owner?.id === user.id) return renderApp(owner);
  if (user && verifiedTabUser === user.id) {
    if (profileError) return (
      <AuthCard title="Não foi possível abrir seu perfil" text="Seus dados não foram alterados. Atualize a página para tentar novamente.">
        <button className="primary submit" onClick={() => location.reload()}>Tentar novamente</button>
        <button className="auth-switch" onClick={() => supabase.auth.signOut()}>Sair</button>
      </AuthCard>
    );
    return <div className="boot"><LiquidBrand /><p>Preparando seu perfil…</p></div>;
  }

  return (
    <div className="onboarding">
      <div className="onboard-brand"><AnimatedAlencarBrand /></div>
      <div className="onboard-card">
        <div className="onboard-icon"><ShieldCheck /></div>
        <h1>{mode === "login" ? "Acesse seu Finance Hub" : mode === "forgot" ? "Redefina sua senha" : "Crie sua conta segura"}</h1>
        <p>{mode === "login" ? "Entre com seu e-mail e senha." : mode === "forgot" ? "Informe seu e-mail para receber um link de recuperação seguro." : "Cada cliente recebe um ambiente financeiro privado e isolado."}</p>
        {error && <div className="form-error">{error}</div>}
        {message && <div className="form-success">{message}</div>}
        {mode === "login" ? (
          <form onSubmit={signIn}>
            <label>E-mail<input name="email" type="email" required autoComplete="email" /></label>
            <label>Senha<input name="password" type="password" minLength="10" required autoComplete="current-password" /></label>
            <button className="primary submit">Entrar com segurança</button>
          </form>
        ) : mode === "forgot" ? (
          <>
            <form onSubmit={requestPasswordReset}>
              <label>E-mail da conta<input name="email" type="email" required autoComplete="email" autoFocus value={recoveryEmail} onChange={(event) => setRecoveryEmail(event.target.value)} /></label>
              <button className="primary submit" disabled={authBusy}>{authBusy ? "Enviando…" : "Enviar link de recuperação"}</button>
            </form>
            <button className="auth-switch" disabled={authBusy || !recoveryEmail.trim()} onClick={resendSignupConfirmation}>
              Ainda não confirmou o cadastro? Reenviar confirmação
            </button>
          </>
        ) : (
          <form onSubmit={register}>
            <label>Seu nome<input name="name" required minLength="2" autoFocus /></label>
            <label>E-mail<input name="email" type="email" required autoComplete="email" /></label>
            <label>Senha forte<input name="password" type="password" minLength="10" required autoComplete="new-password" /></label>
            <button className="primary submit">Criar conta</button>
          </form>
        )}
        {mode === "login" && (
          <button className="auth-switch" onClick={() => { setMode("forgot"); setError(""); setMessage(""); }}>
            Esqueci minha senha
          </button>
        )}
        <button className="auth-switch" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); setMessage(""); }}>
          {mode === "login" ? "Primeiro acesso? Criar conta" : "Voltar para o login"}
        </button>
        <small>Conta com e-mail confirmado e dados isolados por usuário.</small>
      </div>
    </div>
  );
}
