import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EMBEDDING_DIMS, type EmbeddingStatus, type PendingEmbedding, type SearchPage } from "@symb/shared";
import { closeSql, getSql } from "@/lib/db";
import * as cronRoute from "@/app/api/cron/route";
import * as embeddingsRoute from "@/app/api/embeddings/route";
import * as pendingRoute from "@/app/api/embeddings/pending/route";
import * as resetRoute from "@/app/api/embeddings/reset/route";
import * as itemsRoute from "@/app/api/items/route";
import * as itemRoute from "@/app/api/items/[id]/route";
import * as relatedRoute from "@/app/api/items/[id]/related/route";
import * as semanticRoute from "@/app/api/search/semantic/route";
import * as shuffleRoute from "@/app/api/shuffle/route";
import { processPendingOnServer } from "@/server/embeddings";
import { createTestUser, ctx, req } from "./helpers";

type TestUser = Awaited<ReturnType<typeof createTestUser>>;
let me: TestUser;
let other: TestUser;
const ids: Record<string, string> = {};
const LOCAL = "local:multilingual-e5-small";

/** Vetor de teste: perto do "assunto" k (um eixo), com um pouco de ruído determinístico. */
function topic(k: number, wobble = 0) {
  const v = Array.from({ length: EMBEDDING_DIMS }, (_, i) => Math.sin(i * 7 + wobble) * 0.02);
  v[k] = 1;
  const norm = Math.hypot(...v);
  return v.map((x) => x / norm);
}

async function call<T>(res: Response | Promise<Response>, status = 200): Promise<T> {
  const r = await res;
  const body = r.status === 204 ? null : await r.json();
  expect(r.status, JSON.stringify(body)).toBe(status);
  return body as T;
}
const post = async (body: unknown, token = me.token) =>
  (await call<{ item: { id: string } }>(itemsRoute.POST(req("POST", "/api/items", { token, body })), 201)).item.id;
const pending = (limit = 64, token = me.token) =>
  call<{ model: string; items: PendingEmbedding[] }>(pendingRoute.GET(req("GET", `/api/embeddings/pending?limit=${limit}`, { token })));
const save = (body: unknown, status = 200) =>
  call<{ saved: number; stale: number }>(embeddingsRoute.POST(req("POST", "/api/embeddings", { token: me.token, body })), status);
const related = (id: string) =>
  call<{ status: string; items: { id: string; similarity: number }[] }>(
    relatedRoute.GET(req("GET", `/api/items/${id}/related`, { token: me.token }), ctx({ id })),
  );
const status = () => call<EmbeddingStatus>(embeddingsRoute.GET(req("GET", "/api/embeddings", { token: me.token })));

const vectors: Record<string, number[]> = {};

beforeAll(async () => {
  me = await createTestUser();
  other = await createTestUser();
  ids.gardenNote = await post({ type: "note", note: "Jardins ensinam paciência: nada cresce na pressa." });
  ids.gardenHighlight = await post({
    type: "highlight",
    url: "https://jardins.exemplo.com/lento",
    pageTitle: "Jardins lentos",
    text: "Um jardim leva décadas para ficar pronto.",
  });
  ids.economy = await post({
    type: "link",
    url: "https://economia.exemplo.com/atencao",
    title: "A economia da atenção",
    contentText: "Plataformas competem pelo nosso tempo.",
  });
  ids.economyHighlight = await post({
    type: "highlight",
    url: "https://economia.exemplo.com/atencao",
    text: "Nosso tempo virou mercadoria.",
  });
  ids.emptyImage = await post({ type: "image", imageUrl: "https://exemplo.com/x.png" });
  await post({ type: "note", note: "Item de outra pessoa." }, other.token);

  // O destaque cria a página de origem dele: ela também entra na fila.
  const parent = await call<{ parentId: string }>(
    itemRoute.GET(req("GET", `/api/items/${ids.gardenHighlight}`, { token: me.token }), ctx({ id: ids.gardenHighlight! })),
  );
  ids.gardenPage = parent.parentId;
  vectors[ids.gardenNote!] = topic(0, 1);
  vectors[ids.gardenHighlight!] = topic(0, 2);
  vectors[ids.gardenPage!] = topic(0, 3);
  vectors[ids.economy!] = topic(1, 1);
  vectors[ids.economyHighlight!] = topic(1, 2);
});

afterAll(async () => {
  await me?.cleanup();
  await other?.cleanup();
  await closeSql();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("fila de indexação (provedor local)", () => {
  it("entrega o texto de cada item; item sem texto sai da fila", async () => {
    expect(await status()).toMatchObject({ provider: "local", model: LOCAL, runsIn: "browser", hubModel: "Xenova/multilingual-e5-small" });
    const queue = await pending();
    expect(queue.model).toBe(LOCAL);
    expect(queue.items.map((i) => i.id).sort()).toEqual(
      [ids.gardenNote, ids.gardenHighlight, ids.gardenPage, ids.economy, ids.economyHighlight].sort(),
    );
    expect(queue.items.find((i) => i.id === ids.economy)!.text).toBe("A economia da atenção\nPlataformas competem pelo nosso tempo.");
    expect((await status()).counts).toMatchObject({ total: 6, pending: 5, error: 1, done: 0 });
  });

  it("valida modelo e tamanho do vetor", async () => {
    const [first] = (await pending(1)).items;
    await save({ model: "outro:modelo", items: [{ id: first!.id, updatedAt: first!.updatedAt, embedding: topic(5) }] }, 409);
    await save({ model: LOCAL, items: [{ id: first!.id, updatedAt: first!.updatedAt, embedding: [1, 2, 3] }] }, 400);
  });

  it("descarta o vetor se o item mudou depois de lido", async () => {
    const queue = await pending();
    const note = queue.items.find((i) => i.id === ids.gardenNote)!;
    await call(itemRoute.PATCH(req("PATCH", `/api/items/${ids.gardenNote}`, { token: me.token, body: { note: "Jardins ensinam paciência." } }), ctx({ id: ids.gardenNote! })));
    expect(await save({ model: LOCAL, items: [{ id: note.id, updatedAt: note.updatedAt, embedding: vectors[note.id] }] })).toEqual({ saved: 0, stale: 1 });
  });

  it("guarda os vetores; editar o texto põe o item de volta na fila", async () => {
    const queue = await pending();
    const result = await save({
      model: LOCAL,
      items: queue.items.map((i) => ({ id: i.id, updatedAt: i.updatedAt, embedding: vectors[i.id] })),
    });
    expect(result).toEqual({ saved: 5, stale: 0 });
    expect((await status()).counts).toMatchObject({ done: 5, pending: 0, error: 1 });
    expect((await pending()).items).toHaveLength(0);

    // Só tags não mudam o sentido indexado; a nota muda.
    await call(itemRoute.PATCH(req("PATCH", `/api/items/${ids.economy}`, { token: me.token, body: { tags: ["mídia"] } }), ctx({ id: ids.economy! })));
    expect((await pending()).items).toHaveLength(0);
    await call(itemRoute.PATCH(req("PATCH", `/api/items/${ids.economy}`, { token: me.token, body: { note: "Reler." } }), ctx({ id: ids.economy! })));
    const again = await pending();
    expect(again.items.map((i) => i.id)).toEqual([ids.economy]);
    await save({ model: LOCAL, items: [{ id: ids.economy, updatedAt: again.items[0]!.updatedAt, embedding: vectors[ids.economy!] }] });
  });
});

describe("ideias relacionadas", () => {
  it("as mais próximas primeiro, de outras fontes", async () => {
    const r = await related(ids.gardenNote!);
    expect(r.status).toBe("ready");
    expect(r.items.slice(0, 2).map((i) => i.id).sort()).toEqual([ids.gardenHighlight, ids.gardenPage].sort());
    expect(r.items[0]!.similarity).toBeGreaterThan(r.items[r.items.length - 1]!.similarity);
    expect(r.items.map((i) => i.id)).not.toContain(ids.gardenNote);
  });

  it("não mostra a própria página, os destaques dela nem o mesmo endereço", async () => {
    expect((await related(ids.economy!)).items.map((i) => i.id)).not.toContain(ids.economyHighlight);
    expect((await related(ids.economyHighlight!)).items.map((i) => i.id)).not.toContain(ids.economy);
    // O destaque do jardim e a página dele também não se mostram um ao outro.
    expect((await related(ids.gardenHighlight!)).items.map((i) => i.id)).not.toContain(ids.gardenPage);
    expect((await related(ids.gardenHighlight!)).items[0]!.id).toBe(ids.gardenNote);
  });

  it("item ainda sem vetor ou sem texto", async () => {
    expect(await related(ids.emptyImage!)).toEqual({ status: "unavailable", items: [] });
    const fresh = await post({ type: "note", note: "Ainda não indexada." });
    expect(await related(fresh)).toEqual({ status: "pending", items: [] });
    await call(itemRoute.DELETE(req("DELETE", `/api/items/${fresh}`, { token: me.token }), ctx({ id: fresh })), 204);
  });

  it("de outra pessoa: 404", async () => {
    await call(relatedRoute.GET(req("GET", `/api/items/${ids.gardenNote}/related`, { token: other.token }), ctx({ id: ids.gardenNote! })), 404);
  });

  it("shuffle a partir de um item sorteia entre os próximos", async () => {
    const res = await call<{ items: { id: string }[] }>(shuffleRoute.GET(req("GET", `/api/shuffle?n=2&from=${ids.gardenNote}`, { token: me.token })));
    expect(res.items).toHaveLength(2);
    for (const i of res.items) expect(i.id).not.toBe(ids.gardenNote);
  });
});

describe("busca por sentido", () => {
  const semantic = (body: unknown, status = 200, token = me.token) =>
    call<SearchPage>(semanticRoute.POST(req("POST", "/api/search/semantic", { token, body })), status);

  it("ordena pela proximidade do vetor da consulta e respeita filtros", async () => {
    const page = await semantic({ embedding: topic(1, 9) });
    expect(page.items.slice(0, 2).map((i) => i.id).sort()).toEqual([ids.economy, ids.economyHighlight].sort());
    expect((await semantic({ embedding: topic(0, 9), type: "note" })).items.map((i) => i.id)).toEqual([ids.gardenNote]);
    expect((await semantic({ embedding: topic(0, 9) }, 200, other.token)).items).toHaveLength(0);
  });

  it("pagina e tem limite", async () => {
    const first = await semantic({ embedding: topic(0), limit: 2 });
    expect(first.items).toHaveLength(2);
    const second = await semantic({ embedding: topic(0), limit: 2, cursor: first.nextCursor });
    expect(new Set([...first.items, ...second.items].map((i) => i.id)).size).toBe(4);
  });

  it("com o provedor local, sem vetor não dá", async () => {
    await semantic({ q: "jardins" }, 400);
    await semantic({}, 400);
  });
});

describe("reindexar e tarefas agendadas", () => {
  it("indexar de novo põe tudo na fila", async () => {
    expect(await call<{ pending: number }>(resetRoute.POST(req("POST", "/api/embeddings/reset", { token: me.token })))).toEqual({ pending: 6 });
    expect((await status()).counts.pending).toBe(6); // a imagem sem texto sai de novo quando a fila for lida
    expect((await pending()).items).toHaveLength(5);
    expect((await status()).counts).toMatchObject({ pending: 5, error: 1 });
  });

  it("cron exige CRON_SECRET", async () => {
    vi.stubEnv("CRON_SECRET", "segredo-de-teste-123");
    expect((await cronRoute.GET(new Request("http://localhost/api/cron"))).status).toBe(401);
    expect((await cronRoute.GET(new Request("http://localhost/api/cron", { headers: { authorization: "Bearer errado-de-teste-123" } }))).status).toBe(401);
    const ok = await cronRoute.GET(new Request("http://localhost/api/cron", { headers: { authorization: "Bearer segredo-de-teste-123" } }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).embeddings).toMatchObject({ processed: 0 });
  });

  it("provedor OpenAI: o servidor indexa e busca por texto", async () => {
    vi.stubEnv("EMBEDDINGS_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "sk-teste");
    const realFetch = globalThis.fetch;
    const calls: { model: string; dimensions: number; input: string[] }[] = [];
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      if (!String(url).startsWith("https://api.openai.com/")) return realFetch(url, init);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer sk-teste");
      const body = JSON.parse(String(init?.body)) as { model: string; dimensions: number; input: string[] };
      calls.push(body);
      const data = body.input.map((text, index) => ({ index, embedding: topic(/jardi/i.test(text) ? 0 : 1, index) }));
      return Response.json({ data });
    });

    expect((await status()).runsIn).toBe("server");
    const result = await processPendingOnServer(getSql(), { userId: me.id });
    expect(result.processed).toBe(5);
    expect(calls[0]).toMatchObject({ model: "text-embedding-3-small", dimensions: 384 });
    expect((await status()).counts).toMatchObject({ done: 5, pending: 0 });

    const page = await call<SearchPage>(semanticRoute.POST(req("POST", "/api/search/semantic", { token: me.token, body: { q: "jardins" } })));
    expect(page.items[0]!.id).toBeDefined();
    expect([ids.gardenNote, ids.gardenHighlight, ids.gardenPage]).toContain(page.items[0]!.id);

    // Voltar ao local: os vetores da OpenAI não servem, tudo volta para a fila.
    vi.unstubAllEnvs();
    expect((await status()).counts.pending).toBe(6);
  });
});
