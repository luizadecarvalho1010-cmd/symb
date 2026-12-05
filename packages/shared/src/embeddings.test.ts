import { describe, expect, it } from "vitest";
import { EMBEDDING_DIMS, embeddingText, embeddingsSaveSchema, semanticSearchSchema } from "./embeddings";

describe("embeddingText", () => {
  it("destaque: o trecho e a nota antes do título da página", () => {
    expect(
      embeddingText({ type: "highlight", highlightText: "Prestar  atenção\né raro.", note: "Bom.", title: "A economia" }),
    ).toBe("Prestar atenção é raro.\nBom.\nA economia");
  });

  it("link: título, descrição, nota e o começo do texto, até o limite", () => {
    const text = embeddingText({ type: "link", title: "T", description: "D", contentText: "x ".repeat(5000) });
    expect(text.startsWith("T\nD\nx x")).toBe(true);
    expect(text.length).toBeLessThanOrEqual(2000);
  });

  it("item sem texto vira string vazia", () => {
    expect(embeddingText({ type: "image" })).toBe("");
  });
});

describe("schemas", () => {
  const vec = Array.from({ length: EMBEDDING_DIMS }, () => 0.01);
  it("exige 384 números", () => {
    const item = { id: crypto.randomUUID(), updatedAt: "2026-12-05 10:00:00+00", embedding: vec };
    expect(embeddingsSaveSchema.safeParse({ model: "m", items: [item] }).success).toBe(true);
    expect(embeddingsSaveSchema.safeParse({ model: "m", items: [{ ...item, embedding: vec.slice(1) }] }).success).toBe(false);
    expect(embeddingsSaveSchema.safeParse({ model: "m", items: [{ ...item, embedding: [...vec.slice(1), Number.NaN] }] }).success).toBe(false);
  });
  it("busca por sentido precisa de texto ou vetor", () => {
    expect(semanticSearchSchema.safeParse({}).success).toBe(false);
    expect(semanticSearchSchema.safeParse({ q: "foco" }).success).toBe(true);
    expect(semanticSearchSchema.safeParse({ embedding: vec }).success).toBe(true);
  });
});
