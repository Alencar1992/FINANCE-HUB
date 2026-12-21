const MAX_URL = 2048;
const supportedMime = /^image\/(jpeg|png|webp|gif|avif)$/i;

export function safeWishUrl(value) {
  const input = String(value ?? "").trim();
  if (!input) return null;
  const invalid = () => new Error("Use um link público HTTPS válido, sem usuário ou senha.");
  if (input.length > MAX_URL || /[\s\\\u0000-\u001f\u007f]/.test(input)) throw invalid();
  let url;
  try { url = new URL(input); } catch { throw invalid(); }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !host.includes(".") || /^\d+(?:\.\d+)*$/.test(host) || host.includes(":") ||
      /(?:^|\.)(localhost|local|internal|lan|home|test|invalid)$/.test(host)) throw invalid();
  return url.href;
}

export function displayWishUrl(value) {
  try { return safeWishUrl(value); } catch { return null; }
}

function optionalText(value, max, label) {
  const text = String(value ?? "").trim();
  if (text.length > max) throw new Error(`${label}: máximo de ${max} caracteres.`);
  return text || null;
}

export function wishMetadata({ product, store, image, source, credit, isGift, recipient }) {
  const gift = isGift ? optionalText(recipient, 120, "Destinatário") : null;
  if (isGift && !gift) throw new Error("Informe o nome do destinatário do presente.");
  const imageUrl = safeWishUrl(image);
  return {
    product_url: safeWishUrl(product), store_name: optionalText(store, 160, "Loja"),
    image_url: imageUrl, image_source_url: imageUrl ? safeWishUrl(source) : null,
    image_credit: imageUrl ? optionalText(credit, 500, "Crédito da foto") : null,
    gift_recipient: gift,
  };
}

const plainText = value => String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const decodeAttr = value => String(value || "").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'");
const requestOptions = { credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" };

export async function searchWishImages(name, { request = fetch, signal } = {}) {
  const query = String(name || "").trim().slice(0, 160);
  if (!query) return [];
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.search = new URLSearchParams({ action: "query", format: "json", origin: "*", generator: "search", gsrnamespace: "6", gsrlimit: "8", gsrsearch: query, prop: "imageinfo", iiprop: "url|mime|extmetadata", iiurlwidth: "480", iiextmetadatafilter: "Artist|LicenseShortName" });
  const response = await request(url.href, { ...requestOptions, signal });
  if (!response.ok) throw new Error("A busca de imagens está indisponível.");
  const data = await response.json();
  if (data.error) throw new Error("A busca de imagens está indisponível.");
  return Object.values(data.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0)).flatMap(page => {
    const info = page.imageinfo?.[0];
    const image = displayWishUrl(info?.thumburl || info?.url);
    const source = displayWishUrl(info?.descriptionurl);
    if (!image || !source || !supportedMime.test(info?.mime || "")) return [];
    const credit = [plainText(info.extmetadata?.Artist?.value), plainText(info.extmetadata?.LicenseShortName?.value)].filter(Boolean).join(" · ").slice(0, 500);
    return [{ url: image, title: String(page.title || "Foto").replace(/^File:/, ""), source, credit }];
  }).slice(0, 8);
}

// Never insert a remote document into the DOM or follow redirects to local destinations.
export async function imageFromProductLink(value, { request = fetch, signal } = {}) {
  const url = safeWishUrl(value);
  if (!url) return null;
  if (/\.(jpe?g|png|webp|gif|avif)$/i.test(new URL(url).pathname)) return url;
  try {
    const response = await request(url, { ...requestOptions, signal });
    if (!response.ok) return null;
    const type = (response.headers.get("content-type") || "").split(";")[0];
    if (supportedMime.test(type)) return url;
    if (type !== "text/html" || Number(response.headers.get("content-length")) > 512000) return null;
    let html = "";
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let size = 0;
      try {
        while (size < 512000) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          size += chunk.length;
          html += decoder.decode(chunk, { stream: true });
          if (/<\/head\s*>/i.test(html)) break;
        }
      } finally { await reader.cancel().catch(() => {}); }
    } else { html = (await response.text()).slice(0, 512000); }
    const tags = html.split(/<\/head\s*>/i)[0].match(/<meta\b[^>]{0,4096}>/gi) || [];
    for (const tag of tags) {
      const attrs = Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)].map(match => [match[1].toLowerCase(), decodeAttr(match[2] ?? match[3] ?? match[4])]));
      if (["og:image", "og:image:secure_url", "twitter:image"].includes(attrs.property || attrs.name) && attrs.content) {
        const image = displayWishUrl(new URL(attrs.content, url).href);
        if (image) return image;
      }
    }
    return null;
  } catch (error) { if (signal?.aborted) throw error; return null; }
}
