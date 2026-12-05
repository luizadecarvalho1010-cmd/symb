import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { captureSelection, normalizeSelectionText } from "../src/lib/selection";

function select(html: string, pick: (doc: Document) => Range) {
  const dom = new JSDOM(`<body>${html}</body>`);
  const doc = dom.window.document;
  const range = pick(doc);
  const sel = doc.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
  return doc;
}

/** Seleciona `needle` dentro do primeiro nó de texto que o contém. */
function rangeOf(doc: Document, needle: string): Range {
  const walker = doc.createTreeWalker(doc.body, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const i = n.textContent!.indexOf(needle);
    if (i >= 0) {
      const r = doc.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + needle.length);
      return r;
    }
  }
  throw new Error("trecho não encontrado");
}

describe("captureSelection", () => {
  const long = "Antes disso, muita coisa aconteceu. ".repeat(20);
  const html = `<article><p>${long}Prestar atenção é a forma mais rara de generosidade. Depois vem o resto da frase, ${long}</p><p>Outro parágrafo.</p></article>`;

  it("captura o trecho, o parágrafo ao redor e as âncoras", () => {
    const doc = select(html, (d) => rangeOf(d, "Prestar atenção é a forma mais rara de generosidade."));
    const s = captureSelection(doc)!;
    expect(s.text).toBe("Prestar atenção é a forma mais rara de generosidade.");
    expect(s.context).toContain("Prestar atenção é a forma mais rara de generosidade. Depois vem o resto");
    expect(s.context!.length).toBeLessThan(800); // não traz o parágrafo inteiro
    expect(s.context).not.toContain("Outro parágrafo");
    expect(s.prefix.endsWith("aconteceu. ")).toBe(true);
    expect(s.suffix.startsWith(" Depois vem")).toBe(true);
  });

  it("não corta palavras nas bordas do contexto", () => {
    const doc = select(html, (d) => rangeOf(d, "forma mais rara"));
    const s = captureSelection(doc)!;
    const words = new Set(`${long} Prestar atenção é a forma mais rara de generosidade. Depois vem o resto da frase,`.split(/\s+/));
    const parts = s.context!.split(" ");
    expect(words.has(parts[0]!)).toBe(true);
    expect(words.has(parts[parts.length - 1]!)).toBe(true);
  });

  it("seleção vazia devolve null; sem seleção usa o texto do menu", () => {
    const dom = new JSDOM("<p>oi</p>");
    expect(captureSelection(dom.window.document)).toBeNull();
    expect(captureSelection(dom.window.document, "  texto do menu ")).toEqual({
      text: "texto do menu",
      context: null,
      prefix: "",
      suffix: "",
    });
  });

  it("trecho que é o parágrafo inteiro não repete o contexto", () => {
    const doc = select("<p>Uma frase curta e completa.</p>", (d) => {
      const r = d.createRange();
      r.selectNodeContents(d.querySelector("p")!);
      return r;
    });
    expect(captureSelection(doc)!.context).toBeNull();
  });
});

describe("normalizeSelectionText", () => {
  it("preserva parágrafos e junta espaços", () => {
    expect(normalizeSelectionText("  um   dois três \n\n\n\n quatro  ")).toBe("um dois três\n\nquatro");
  });
});
