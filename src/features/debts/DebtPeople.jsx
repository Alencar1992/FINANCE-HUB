import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { activePeople, normalizePersonName } from "./debt-responsibles";
import { addDebtPeople, addDebtPerson, fetchPeople, updateDebtPerson } from "./debt-service";

const cleanName = name => name.trim().replace(/\s+/g, " ");
const validName = name => name.length >= 2 && name.length <= 80;

const DebtPeopleContext = createContext({ people: [], defaultId: "", status: "loading" });

export function DebtPeopleProvider({ ownerId, children }) {
  const [people, setPeople] = useState([]);
  const [status, setStatus] = useState("loading");
  const refresh = useCallback(async () => {
    const { data, error } = await fetchPeople(ownerId);
    if (error) { setStatus("error"); return false; }
    setPeople(data);
    setStatus("ready");
    return true;
  }, [ownerId]);
  useEffect(() => { refresh(); }, [refresh]);

  async function add(name) {
    const clean = cleanName(name);
    if (!validName(clean)) throw new Error("Informe um nome de 2 a 80 caracteres.");
    const previous = people.find(row => normalizePersonName(row.name) === normalizePersonName(clean));
    if (previous) {
      if (!previous.active) await change(previous.id, { active: true });
      return previous.id;
    }
    const { data, error } = await addDebtPerson(ownerId, clean, !people.some(row => row.is_default));
    if (error) throw new Error(error.code === "23505" ? "Este nome já existe ou a lista foi alterada. Atualize e tente de novo." : "Não foi possível salvar a pessoa.");
    await refresh();
    return data.id;
  }
  async function addList(input) {
    const names = input.split(/[,\n]/).map(cleanName).filter(Boolean);
    if (!names.length || names.length > 50 || names.some(name => !validName(name))) throw new Error("Informe até 50 nomes, de 2 a 80 caracteres cada.");
    const known = new Set(people.map(row => normalizePersonName(row.name)));
    const pending = names.filter(name => {
      const key = normalizePersonName(name);
      if (known.has(key)) return false;
      known.add(key);
      return true;
    });
    if (!pending.length) return 0;
    const { error } = await addDebtPeople(ownerId, pending, people.some(row => row.is_default));
    if (error) {
      await refresh();
      throw new Error("Não foi possível adicionar a lista. Confira os nomes e tente novamente.");
    }
    await refresh();
    return pending.length;
  }
  async function change(id, patch) {
    const { error } = Object.hasOwn(patch, "name")
      ? await supabase.rpc("rename_debt_person", { p_person_id: id, p_name: patch.name })
      : await updateDebtPerson(ownerId, id, patch);
    if (error) throw new Error(error.code === "23505" ? "Já existe uma pessoa com esse nome." : "Não foi possível atualizar a pessoa.");
    await refresh();
  }
  async function makeDefault(id) {
    const { error } = await supabase.rpc("set_default_debt_person", { p_person_id: id });
    if (error) throw new Error("Não foi possível definir a pessoa padrão.");
    await refresh();
  }
  const defaultId = people.find(row => row.active && row.is_default)?.id || "";
  return <DebtPeopleContext.Provider value={{ people, status, defaultId, add, addList, change, makeDefault, refresh }}>{children}</DebtPeopleContext.Provider>;
}

export const useDebtPeople = () => useContext(DebtPeopleContext);

export function DebtPersonField({ initialId, legacyName, name = "responsible_id", required = true, onSelect }) {
  const { people, defaultId, status, add } = useDebtPeople();
  const [chosen, setChosen] = useState(null);
  const [newName, setNewName] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const previous = people.find(row => legacyName && normalizePersonName(legacyName) === normalizePersonName(row.name));
  const value = chosen ?? (initialId === undefined && !legacyName ? defaultId : initialId || previous?.id || "");
  const options = activePeople(people, value);
  async function addSelected() {
    setBusy(true); setFeedback("");
    try { const id = await add(newName); setChosen(id); onSelect?.(cleanName(newName)); setNewName(""); }
    catch (error) { setFeedback(error.message); }
    finally { setBusy(false); }
  }
  return <div className="debt-person-field">
    <label>Responsável pela dívida
      <select name={name} value={value} onChange={event => { setChosen(event.target.value); onSelect?.(people.find(row => row.id === event.target.value)?.name || ""); }} required={required}>
        <option value="">{status === "error" ? "Não foi possível carregar a lista" : status === "loading" ? "Carregando…" : legacyName && !previous ? `Sem vínculo · ${legacyName}` : "Selecione uma pessoa"}</option>
        {options.map(row => <option key={row.id} value={row.id}>{row.name}{row.active ? "" : " (arquivado)"}</option>)}
        {status === "ready" && <option value="other">Outros — adicionar pessoa</option>}
      </select>
    </label>
    {value === "other" && <div className="debt-person-add"><label>Nome da nova pessoa<input value={newName} maxLength={80} onChange={event => setNewName(event.target.value)} /></label><button type="button" disabled={busy || newName.trim().length < 2} onClick={addSelected}>Adicionar à lista</button></div>}
    {feedback && <small role="alert">{feedback}</small>}
  </div>;
}

export function ManageDebtPeople() {
  const { people, status, add, addList, change, makeDefault, refresh } = useDebtPeople();
  const [name, setName] = useState("");
  const [names, setNames] = useState("");
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(null);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action) {
    setBusy(true); setFeedback(""); setMessage("");
    try { await action(); }
    catch (error) { setFeedback(error.message); }
    finally { setBusy(false); }
  }
  return <details className="debt-people-manager">
    <summary>Gerenciar pessoas</summary>
    <p>Arquivar tira a pessoa da seleção de novas despesas, sem apagar suas dívidas. Para arquivar a pessoa padrão, escolha outra primeiro.</p>
    {status === "error" ? <button type="button" onClick={refresh}>Recarregar lista</button> :
      <form onSubmit={event => { event.preventDefault(); run(async () => { if (editing) await change(editing.id, { name: cleanName(name) }); else await add(name); setName(""); setEditing(null); }); }}>
        <label>{editing ? "Editar nome" : "Adicionar pessoa"}<input value={name} onChange={event => setName(event.target.value)} required minLength={2} maxLength={80} /></label>
        <button disabled={busy || status !== "ready"}>{editing ? "Salvar nome" : "Adicionar"}</button>
        {editing && <button type="button" onClick={() => { setEditing(null); setName(""); }}>Cancelar edição</button>}
      </form>}
    {feedback && <p role="alert">{feedback}</p>}
    {!editing && status === "ready" && <form className="debt-people-bulk" onSubmit={event => { event.preventDefault(); run(async () => { const count = await addList(names); setNames(""); setMessage(count ? `${count} nome(s) adicionado(s).` : "Esses nomes já estão na lista."); }); }}>
      <label>Nomes para adicionar em lote<textarea value={names} onChange={event => setNames(event.target.value)} placeholder="Um nome por linha ou separado por vírgula" maxLength={4100} rows={2} required /></label>
      <button disabled={busy || !names.trim()}>Adicionar lista</button>
    </form>}
    {message && <p role="status">{message}</p>}
    <ul>{people.map(row => <li key={row.id}>
      <span>{row.name}{row.is_default ? " · Padrão" : !row.active ? " · Arquivado" : ""}</span>
      <button type="button" disabled={busy} onClick={() => { setEditing(row); setName(row.name); }}>Editar</button>
      {row.active && !row.is_default && <button type="button" disabled={busy} onClick={() => run(() => makeDefault(row.id))}>Definir como padrão</button>}
      {!row.is_default && <button type="button" disabled={busy} onClick={() => run(() => change(row.id, { active: !row.active }))}>{row.active ? "Arquivar" : "Reativar"}</button>}
    </li>)}</ul>
  </details>;
}
