import { describe, expect, it, vi } from "vitest";
import { safeWishUrl, wishMetadata, searchWishImages, imageFromProductLink } from "../src/features/wishes/wish-media";

describe("Metadados de desejos", () => {
  it("aceita HTTPS público e normaliza espaços", () => {
    expect(safeWishUrl(" https://loja.example/produto ")).toBe("https://loja.example/produto");
    expect(safeWishUrl("")).toBeNull();
  });
  it.each(["javascript:alert(1)", "data:image/svg+xml,x", "http://loja.example", "https://localhost/a", "https://127.0.0.1/a", "https://[::1]/", "https://usuario:senha@loja.example/a", "https://router.local/a", "https://loja.example/\nfoo"])("rejeita endereço não seguro: %s", url => {
    expect(() => safeWishUrl(url)).toThrow();
  });
  it("exige destinatário quando presente e o limpa quando desmarcado", () => {
    expect(() => wishMetadata({ isGift: true, recipient: "  " })).toThrow(/destinatário/i);
    expect(wishMetadata({ isGift: true, recipient: " Ana ", store: " Loja Centro " })).toMatchObject({ gift_recipient: "Ana", store_name: "Loja Centro" });
    expect(wishMetadata({ isGift: false, recipient: "Ana" }).gift_recipient).toBeNull();
  });
  it("preserva origem e crédito apenas se houver foto", () => {
    expect(wishMetadata({ image: "", source: "https://example.org/p", credit: "Autor" })).toMatchObject({ image_url: null, image_source_url: null, image_credit: null });
  });
  it("busca candidatos no Commons e descarta imagens inválidas", async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ query: { pages: {
      1: { title: "File:Controle.jpg", index: 1, imageinfo: [{ thumburl: "https://upload.wikimedia.org/controle.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:Controle.jpg", mime: "image/jpeg", extmetadata: { Artist: { value: "Autor" }, LicenseShortName: { value: "CC BY 4.0" } } }] },
      2: { title: "File:Inválido", imageinfo: [{ url: "javascript:alert(1)", mime: "image/jpeg" }] },
    } } }) });
    const result = await searchWishImages("controle Xbox", { request });
    expect(result).toEqual([{ url: "https://upload.wikimedia.org/controle.jpg", title: "Controle.jpg", source: "https://commons.wikimedia.org/wiki/File:Controle.jpg", credit: "Autor · CC BY 4.0" }]);
    const [url, options] = request.mock.calls[0];
    expect(new URL(url).searchParams.get("gsrsearch")).toContain("controle Xbox");
    expect(options.credentials).toBe("omit");
  });
  it("usa link direto sem rede e resolve og:image relativo de página acessível", async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ "content-type": "text/html" }), text: async () => '<meta property="og:image" content="/foto.png"><script>alert(1)</script>' });
    expect(await imageFromProductLink("https://loja.example/produto.jpg", { request })).toBe("https://loja.example/produto.jpg");
    expect(request).not.toHaveBeenCalled();
    expect(await imageFromProductLink("https://loja.example/produto", { request })).toBe("https://loja.example/foto.png");
    expect(request.mock.calls[0][1]).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
  });
  it("trata página que bloqueia CORS como ausência de foto", async () => {
    expect(await imageFromProductLink("https://loja.example/produto", { request: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) })).toBeNull();
  });
});
