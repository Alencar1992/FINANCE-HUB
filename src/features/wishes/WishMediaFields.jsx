import { useEffect, useRef, useState } from "react";
import { ExternalLink, Gift, Image, Search } from "lucide-react";
import { imageFromProductLink, searchWishImages } from "./wish-media";
import { WishPhoto } from "./WishPhoto";

export function WishMediaFields({ item, name, busy }) {
  const [product, setProduct] = useState(item.product_url || "");
  const [photo, setPhoto] = useState(item.image_url || "");
  const [origin, setOrigin] = useState({ source: item.image_source_url || "", credit: item.image_credit || "" });
  const [gift, setGift] = useState(Boolean(item.gift_recipient));
  const [recipient, setRecipient] = useState(item.gift_recipient || "");
  const [results, setResults] = useState([]);
  const [status, setStatus] = useState("");
  const [searching, setSearching] = useState(false);
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    active.current?.abort();
    active.current = null;
    setResults([]);
    setStatus("");
    setSearching(false);
  }, [name]);

  function selectPhoto(url, source = "", credit = "") {
    setPhoto(url); setOrigin({ source, credit }); setResults([]);
  }

  async function lookup(fromLink) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const timeout = setTimeout(() => controller.abort(), 8000);
    setSearching(true); setResults([]); setStatus("");
    try {
      if (fromLink) {
        const url = await imageFromProductLink(product, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (url) { selectPhoto(url, product); setStatus("Imagem encontrada. Confira a prévia antes de salvar."); }
        else setStatus("Não consegui obter a foto desse site. Busque pelo nome ou cole o endereço direto da imagem.");
      } else {
        const options = await searchWishImages(name, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setResults(options);
        setStatus(options.length ? "Escolha a foto que corresponde ao produto." : "Nenhuma foto encontrada. Você pode abrir a busca externa e colar o link da imagem.");
      }
    } catch (error) {
      if (active.current === controller) setStatus(controller.signal.aborted ? "A busca demorou demais. Tente novamente ou cole a foto." : error.message || "Busca indisponível.");
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) { setSearching(false); active.current = null; }
    }
  }

  return <>
    <div className="wish-fields">
        <label>Link do produto<input type="url" name="product_url" maxLength={2048} value={product} onChange={event => { active.current?.abort(); setProduct(event.target.value); }} placeholder="https://loja.com/produto" /></label>
      <label>Loja física ou online<input name="store_name" maxLength={160} defaultValue={item.store_name || ""} placeholder="Ex.: Loja do shopping" /></label>
    </div>
    <div className="wish-media-editor">
      <WishPhoto url={photo} name="Prévia da foto do produto" />
      <div className="wish-media-inputs">
        <label>Link direto da foto<input name="image_url" type="url" maxLength={2048} value={photo} onChange={event => { active.current?.abort(); selectPhoto(event.target.value); }} placeholder="https://…/foto.jpg" /></label>
        <input type="hidden" name="image_source_url" value={origin.source} />
        <input type="hidden" name="image_credit" value={origin.credit} />
        <div className="wish-media-actions">
          <button type="button" disabled={busy || searching || !product.trim()} onClick={() => lookup(true)}><Image />Foto do link</button>
          <button type="button" disabled={busy || searching || !name.trim()} onClick={() => lookup(false)}><Search />Buscar foto</button>
          {name.trim() && <a href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(name.trim())}`} target="_blank" rel="noopener noreferrer"><ExternalLink />Buscar na web</a>}
        </div>
        <small>Busca gratuita no Wikimedia Commons. Algumas lojas bloqueiam a leitura da foto; nesse caso, copie o link direto da imagem.</small>
        {searching && <p role="status">Buscando foto…</p>}
        {status && <p role="status">{status}</p>}
        {origin.credit && <small>{origin.credit}</small>}
      </div>
    </div>
    {results.length > 0 && <div className="wish-media-results" aria-label="Resultados de imagens">{results.map((result, i) => <button type="button" key={`${result.url}-${i}`} disabled={busy} onClick={() => { selectPhoto(result.url, result.source, result.credit); setStatus("Foto selecionada."); }}>
      <WishPhoto url={result.url} name={result.title} /><span>{result.title}</span><small>{result.credit}</small>
    </button>)}</div>}
    <div className="wish-gift-field">
      <label className="installment-toggle"><input type="checkbox" checked={gift} name="is_gift" onChange={event => { setGift(event.target.checked); if (!event.target.checked) setRecipient(""); }} /><Gift aria-hidden="true" /> É presente?</label>
      {gift ? <label>Nome do destinatário<input name="gift_recipient" maxLength={120} required value={recipient} onChange={event => setRecipient(event.target.value)} placeholder="Para quem é o presente?" /></label> : <small>Compra para mim mesmo.</small>}
    </div>
  </>;
}
