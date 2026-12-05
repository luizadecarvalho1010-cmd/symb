import { describe, expect, it } from "vitest";
import { itemCreateSchema, itemListQuerySchema, itemUpdateSchema } from "./schemas";

describe("itemCreateSchema", () => {
  it("aceita um link mínimo", () => {
    const r = itemCreateSchema.parse({ type: "link", url: "https://a.substack.com/p/x" });
    expect(r.type).toBe("link");
  });

  it("rejeita URL que não é http(s)", () => {
    expect(itemCreateSchema.safeParse({ type: "link", url: "javascript:alert(1)" }).success).toBe(false);
  });

  it("exige texto em highlight", () => {
    expect(itemCreateSchema.safeParse({ type: "highlight", url: "https://a.com", text: "  " }).success).toBe(false);
  });

  it("converte strings vazias em null e deduplica tags ignorando maiúsculas", () => {
    const r = itemCreateSchema.parse({
      type: "note",
      note: "uma ideia",
      title: "",
      tags: ["Filosofia", "filosofia", " ensaios "],
    });
    expect(r.type === "note" && r.title).toBeNull();
    expect(r.tags).toEqual(["Filosofia", "ensaios"]);
  });

  it("rejeita tipo desconhecido", () => {
    expect(itemCreateSchema.safeParse({ type: "video", url: "https://a.com" }).success).toBe(false);
  });
});

describe("itemUpdateSchema", () => {
  it("rejeita campos não editáveis", () => {
    expect(itemUpdateSchema.safeParse({ type: "note" }).success).toBe(false);
  });
});

describe("itemListQuerySchema", () => {
  it("usa limite padrão e converte string em número", () => {
    expect(itemListQuerySchema.parse({}).limit).toBe(30);
    expect(itemListQuerySchema.parse({ limit: "50" }).limit).toBe(50);
  });
});
