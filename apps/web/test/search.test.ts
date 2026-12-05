import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CreateItemResult, SearchPage, Tag } from "@symb/shared";
import { closeSql } from "@/lib/db";
import * as itemsRoute from "@/app/api/items/route";
import * as itemRoute from "@/app/api/items/[id]/route";
import * as searchRoute from "@/app/api/search/route";
import * as tagRoute from "@/app/api/tags/[id]/route";
import * as tagsRoute from "@/app/api/tags/route";
import { getSql } from "@/lib/db";
import { cleanSnippet, searchItems } from "@/server/search";
import { createTestUser, ctx, req } from "./helpers";

type TestUser = Awaited<ReturnType<typeof createTestUser>>;
let me: TestUser;
let other: TestUser;
const ids: Record<string, string> = {};

async function post(body: unknown, token = me.token) {
  const res = await itemsRoute.POST(req("POST", "/api/items", { token, body }));
  expect(res.status).toBeLessThan(300);
  return ((await res.json()) as CreateItemResult).item.id;
}

async function search(params: string, token = me.token): Promise<SearchPage> {
  const res = await searchRoute.GET(req("GET", `/api/search?${params}`, { token }));
  expect(res.status).toBe(200);
  return (await res.json()) as SearchPage;
}
const titles = (p: SearchPage) => p.items.map((i) => i.title ?? i.highlightText ?? i.note);

const filler = "Um parágrafo qualquer sobre outras coisas, para encher o texto. ".repeat(12);

beforeAll(async () => {
  me = await createTestUser();
  other = await createTestUser();
  ids.article = await post({
    type: "link",
    url: "https://exemplo.com/economia-da-atencao",
    title: "A economia da atenção",
    description: "Para onde vai o nosso foco.",
    contentText: `${filler}No fim, o jardim lento é uma forma de resistência ao ruído. ${filler}`,
    tags: ["ensaios"],
  });
  ids.garden = await post({
    type: "link",
    url: "https://exemplo.com/jardins",
    title: "Jardins japoneses",
    contentText: "Pedras, musgo e paciência. Um jardim leva décadas.",
  });
  ids.highlight = await post({
    type: "highlight",
    url: "https://exemplo.com/economia-da-atencao",
    text: "Prestar atenção é a forma mais rara de generosidade.",
    pageTitle: "A economia da atenção",
  });
  ids.note = await post({ type: "note", note: "Ideia: um caderno de citações sobre foco, atenção e silêncio.", tags: ["Projetos Futuros"] });
  ids.image = await post({ type: "image", imageUrl: "https://exemplo.com/a.png", alt: "Mapa de constelações" });
  await post({ type: "note", note: "Atenção: isto é de outra pessoa." }, other.token);
});

afterAll(async () => {
  await me?.cleanup();
  await other?.cleanup();
  await closeSql();
});

describe("busca de texto", () => {
  it("acha sem acento e por começo de palavra, título pesa mais", async () => {
    const page = await search("q=atencao");
    expect(page.items[0]!.id).toBe(ids.article); // no título
    expect(page.items.map((i) => i.id)).toContain(ids.highlight);
    expect(page.items.map((i) => i.id)).toContain(ids.note);
    expect(page.total).toBe(page.items.length);
    expect(page.terms).toEqual(["atencao"]);
    expect((await search("q=ATENÇ")).items.length).toBe(page.items.length);
  });

  it("só os itens do próprio usuário", async () => {
    const page = await search("q=pessoa");
    expect(page.items).toHaveLength(0);
  });

  it("todas as palavras precisam aparecer; frase exata; exclusão; ou", async () => {
    expect(titles(await search(`q=${encodeURIComponent("jardim pedras")}`))).toEqual(["Jardins japoneses"]);
    expect((await search(`q=${encodeURIComponent('"jardim lento"')}`)).items.map((i) => i.id)).toEqual([ids.article]);
    expect((await search(`q=${encodeURIComponent("jardim -japoneses")}`)).items.map((i) => i.id)).toEqual([ids.article]);
    const either = await search(`q=${encodeURIComponent("constelações ou citações")}`);
    expect(either.items.map((i) => i.id).sort()).toEqual([ids.image, ids.note].sort());
  });

  it("acha por tag, texto alternativo e descrição", async () => {
    expect((await search("q=ensaios")).items.map((i) => i.id)).toEqual([ids.article]);
    expect((await search("q=futuros")).items.map((i) => i.id)).toEqual([ids.note]);
    expect((await search("q=mapa")).items.map((i) => i.id)).toEqual([ids.image]);
    expect((await search("q=onde%20vai")).items.map((i) => i.id)).toEqual([ids.article]);
  });

  it("acompanha renomear e remover tags", async () => {
    const tags = (await (await tagsRoute.GET(req("GET", "/api/tags", { token: me.token }))).json()) as { tags: Tag[] };
    const tag = tags.tags.find((t) => t.name === "ensaios")!;
    await tagRoute.PATCH(req("PATCH", `/api/tags/${tag.id}`, { token: me.token, body: { name: "crônicas" } }), ctx({ id: tag.id }));
    expect((await search("q=ensaios")).items).toHaveLength(0);
    expect((await search("q=cronicas")).items.map((i) => i.id)).toEqual([ids.article]);
    await itemRoute.PATCH(req("PATCH", `/api/items/${ids.article}`, { token: me.token, body: { tags: [] } }), ctx({ id: ids.article! }));
    expect((await search("q=cronicas")).items).toHaveLength(0);
  });

  it("mostra o trecho do artigo onde o termo aparece", async () => {
    const hit = (await search("q=resistencia")).items[0]!;
    expect(hit.id).toBe(ids.article);
    expect(hit.snippet).toMatch(/^….*o jardim lento é uma forma de resistência ao ruído\..*…$/);
    expect(hit.snippet!.length).toBeLessThan(310);
    // Começo de palavra: "da" não deve casar no meio de "cidade" etc.; sem conteúdo, sem trecho.
    expect((await search("q=generosidade")).items[0]!.snippet).toBeNull();
  });

  it("combina com filtros de tipo e tag", async () => {
    expect((await search("q=atencao&type=highlight")).items.map((i) => i.id)).toEqual([ids.highlight]);
    expect((await search("q=atencao&type=image")).items).toHaveLength(0);
  });

  it("pagina por relevância", async () => {
    const first = await search("q=economia%20ou%20jardim%20ou%20foco&limit=2");
    expect(first.items).toHaveLength(2);
    expect(first.total).toBeGreaterThan(2);
    const second = await search(`q=economia%20ou%20jardim%20ou%20foco&limit=2&cursor=${first.nextCursor}`);
    expect(second.total).toBeNull();
    const seen = new Set([...first.items, ...second.items].map((i) => i.id));
    expect(seen.size).toBe(first.items.length + second.items.length);
  });

  it("muitos resultados: título e campos principais primeiro, depois os mais novos", async () => {
    const q = { q: "jardim", limit: 30 } as Parameters<typeof searchItems>[2];
    const tiered = await searchItems(getSql(), me.id, q, { rankLimit: 1 });
    // "Jardins japoneses" tem no título; o artigo só no texto.
    expect(tiered.items.map((i) => i.id)).toEqual([ids.garden, ids.article]);
    const page1 = await searchItems(getSql(), me.id, { ...q, limit: 1 }, { rankLimit: 1 });
    const page2 = await searchItems(getSql(), me.id, { ...q, limit: 1, cursor: page1.nextCursor! }, { rankLimit: 1 });
    expect([page1.items[0]!.id, page2.items[0]!.id]).toEqual([ids.garden, ids.article]);
    expect(page2.nextCursor).toBeNull();
  });

  it("sem resultado exato, sugere parecidos (erro de digitação)", async () => {
    const page = await search("q=jardims%20japonezes");
    expect(page.approximate).toBe(true);
    expect(page.items[0]!.id).toBe(ids.garden);
  });

  it("consultas estranhas não quebram nada", async () => {
    for (const q of ["&|!():*", "'", '"', "-", "ou", "a".repeat(300), "\\m", "%", "C++"]) {
      const res = await searchRoute.GET(req("GET", `/api/search?q=${encodeURIComponent(q)}`, { token: me.token }));
      expect(res.status, q).toBe(200);
    }
    const res = await searchRoute.GET(req("GET", "/api/search?q=", { token: me.token }));
    expect(res.status).toBe(400);
    expect((await searchRoute.GET(req("GET", "/api/search?q=x"))).status).toBe(401);
  });
});

describe("cleanSnippet", () => {
  it("corta em limite de palavra com reticências", () => {
    expect(cleanSnippet("lavra um dois três quat", false, false)).toBe("…um dois três…");
    expect(cleanSnippet("Início do texto  com\nquebra", true, true)).toBe("Início do texto com quebra");
  });
});
