import { MAX_IMAGE_DATA_CHARS, itemCreateSchema } from "@symb/shared";
import { describe, expect, it, vi } from "vitest";

vi.mock("wxt/browser", () => ({ browser: {} }));
const { highlightPayload, imagePayload } = await import("../src/lib/save");

const page = {
  url: "https://notasdecampo.substack.com/p/a-economia-da-atencao",
  title: "A economia da atenção",
  description: null,
  siteName: "Notas de Campo",
  author: "Ana Exemplo",
  publishedAt: null,
  coverImageUrl: null,
  contentHtml: null,
  contentText: null,
  lang: "pt",
  isSubstack: true,
  wordCount: 0,
};

describe("payload de destaque", () => {
  it("leva trecho, contexto, página de origem e âncoras; passa na validação do servidor", () => {
    const body = highlightPayload(
      page,
      { text: "Prestar atenção é generosidade.", context: "Antes. Prestar atenção é generosidade. Depois.", prefix: "Antes. ", suffix: " Depois." },
      { note: "  ", tags: ["foco"] },
    );
    expect(body).toMatchObject({
      type: "highlight",
      url: page.url,
      text: "Prestar atenção é generosidade.",
      pageTitle: "A economia da atenção",
      note: null,
      tags: ["foco"],
      metadata: { savedWith: "extension", prefix: "Antes. ", suffix: " Depois." },
    });
    expect(itemCreateSchema.safeParse(body).success).toBe(true);
  });
});

describe("payload de imagem", () => {
  it("imagem da web vai por URL", () => {
    const body = imagePayload({ srcUrl: "https://cdn.example.com/a.jpg", pageUrl: page.url, pageTitle: page.title }, { alt: "Um jardim", dataUrl: null });
    expect(body).toMatchObject({ imageUrl: "https://cdn.example.com/a.jpg", imageData: null, alt: "Um jardim", pageUrl: page.url });
    expect(itemCreateSchema.safeParse(body).success).toBe(true);
  });

  it("imagem embutida (data:/blob:) vai com o conteúdo", () => {
    const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
    const body = imagePayload({ srcUrl: "blob:https://x.com/123", pageUrl: "chrome://newtab" }, { alt: null, dataUrl });
    expect(body).toMatchObject({ imageUrl: null, imageData: dataUrl, pageUrl: null });
    expect(itemCreateSchema.safeParse(body).success).toBe(true);
  });

  it("recusa imagem embutida ilegível ou grande demais", () => {
    expect(() => imagePayload({ srcUrl: "blob:https://x.com/1" }, null)).toThrow("Não foi possível ler");
    const huge = `data:image/png;base64,${"A".repeat(MAX_IMAGE_DATA_CHARS)}`;
    expect(() => imagePayload({ srcUrl: "data:image/png;base64,AAA" }, { alt: null, dataUrl: huge })).toThrow("grande demais");
  });
});
