import { describe, expect, it } from "vitest";
import { hostnameOf, normalizeUrl } from "./url";

describe("normalizeUrl", () => {
  it("remove utm_*, fragmento e barra final", () => {
    expect(normalizeUrl("https://www.Example.com/post/?utm_source=x&utm_medium=y#top")).toBe(
      "https://example.com/post",
    );
  });

  it("remove o parâmetro de indicação do Substack", () => {
    expect(
      normalizeUrl("https://autor.substack.com/p/um-ensaio?r=2abc&utm_campaign=post&triedRedirect=true"),
    ).toBe("https://autor.substack.com/p/um-ensaio");
  });

  it("trata domínios próprios do Substack pelo caminho /p/", () => {
    expect(normalizeUrl("https://www.newsletter.com/p/ensaio?r=xyz")).toBe("https://newsletter.com/p/ensaio");
  });

  it("mantém parâmetros relevantes, em ordem estável", () => {
    expect(normalizeUrl("https://site.com/busca?q=ideias&page=2")).toBe("https://site.com/busca?page=2&q=ideias");
  });

  it("não remove ?r= fora do Substack", () => {
    expect(normalizeUrl("https://site.com/item?r=5")).toBe("https://site.com/item?r=5");
  });

  it("remove ?s= e ?t= só no X/Twitter", () => {
    expect(normalizeUrl("https://x.com/user/status/1?s=20&t=abc")).toBe("https://x.com/user/status/1");
    expect(normalizeUrl("https://blog.com/?s=busca")).toBe("https://blog.com/?s=busca");
  });

  it("unifica http/https e m.", () => {
    expect(normalizeUrl("http://m.site.com/a")).toBe(normalizeUrl("https://site.com/a"));
  });

  it("devolve a entrada se não for URL", () => {
    expect(normalizeUrl("  não é url ")).toBe("não é url");
  });
});

describe("hostnameOf", () => {
  it("extrai o domínio sem www", () => {
    expect(hostnameOf("https://www.site.com/x")).toBe("site.com");
    expect(hostnameOf("lixo")).toBeNull();
  });
});
