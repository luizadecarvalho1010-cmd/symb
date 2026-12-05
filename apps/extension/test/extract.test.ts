import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { extractPage } from "../src/lib/extract";

function load(file: string, url: string) {
  const html = readFileSync(new URL(`./fixtures/${file}`, import.meta.url), "utf8");
  const dom = new JSDOM(html, { url });
  return extractPage(dom.window.document, url);
}

describe("Substack", () => {
  const data = load("substack-post.html", "https://notasdecampo.substack.com/p/a-economia-da-atencao?r=abc&utm_source=email");

  it("lê os metadados", () => {
    expect(data).toMatchObject({
      isSubstack: true,
      title: "A economia da atenção",
      description: "Para onde vai o nosso foco quando tudo disputa por ele?",
      siteName: "Notas de Campo",
      author: "Ana Exemplo",
      publishedAt: "2026-11-02T10:00:00.000Z",
      coverImageUrl: "https://substackcdn.com/image/fetch/w_1200/capa.jpg",
      lang: "pt",
    });
  });

  it("usa a URL canônica (sem ?r= e utm)", () => {
    expect(data.url).toBe("https://notasdecampo.substack.com/p/a-economia-da-atencao");
  });

  it("extrai o texto completo do post", () => {
    for (let i = 1; i <= 5; i++) expect(data.contentText).toContain(`Parágrafo ${i}:`);
    expect(data.contentText).toContain("Prestar atenção é a forma mais rara de generosidade.");
    expect(data.contentHtml).toContain("<h2>Um jardim lento</h2>");
    expect(data.contentHtml).toContain('src="https://substackcdn.com/image/fetch/w_800/jardim.jpg"');
    expect(data.wordCount).toBeGreaterThan(150);
  });

  it("remove convites para assinar, botões, rodapé e comentários", () => {
    const all = `${data.contentHtml} ${data.contentText}`;
    expect(all).not.toMatch(/Assine para receber|Type your email|Assine agora|12 comentários|adorei|Privacy/);
  });

  it("separa parágrafos no texto puro", () => {
    expect(data.contentText).toMatch(/responder\.\n\nParágrafo 2/);
  });
});

describe("blog genérico", () => {
  const data = load("generic-blog.html", "https://quiet.example/2025/slow-reading");

  it("lê JSON-LD com @graph e resolve URLs relativas", () => {
    expect(data).toMatchObject({
      isSubstack: false,
      title: "Slow reading as a practice",
      author: "Sam Writer",
      siteName: "The Quiet Blog",
      publishedAt: "2025-03-10T00:00:00.000Z",
      coverImageUrl: "https://quiet.example/images/cover.png",
    });
    expect(data.contentHtml).toContain('href="https://quiet.example/notes/argue"');
    expect(data.contentHtml).toContain('src="https://quiet.example/images/desk.jpg"');
  });

  it("ignora canônica que aponta para a página inicial", () => {
    expect(data.url).toBe("https://quiet.example/2025/slow-reading");
  });

  it("não traz navegação nem barra lateral", () => {
    expect(data.contentText).not.toMatch(/Popular posts|Footer text/);
  });
});

describe("página que não é artigo", () => {
  it("guarda só os metadados", () => {
    const data = load("non-article.html", "https://store.example/lamps");
    expect(data.title).toBe("Lamps");
    expect(data.coverImageUrl).toBe("https://store.example/lamp.png");
    expect(data.contentHtml).toBeNull();
    expect(data.contentText).toBeNull();
    expect(data.siteName).toBe("store.example");
  });
});
