import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Collection, CreateItemResult, Item, ItemSummary, Page, Tag } from "@symb/shared";
import { closeSql, getSql } from "@/lib/db";
import * as collectionsRoute from "@/app/api/collections/route";
import * as collectionRoute from "@/app/api/collections/[id]/route";
import * as itemsRoute from "@/app/api/items/route";
import * as itemRoute from "@/app/api/items/[id]/route";
import * as lookupRoute from "@/app/api/items/lookup/route";
import * as meRoute from "@/app/api/me/route";
import * as tagsRoute from "@/app/api/tags/route";
import * as tagRoute from "@/app/api/tags/[id]/route";
import * as mergeRoute from "@/app/api/tags/merge/route";
import * as tokensRoute from "@/app/api/tokens/route";
import { revokeToken, createToken } from "@/server/tokens";
import { createTestUser, ctx, req } from "./helpers";

type TestUser = Awaited<ReturnType<typeof createTestUser>>;
let me: TestUser;
let other: TestUser;

beforeAll(async () => {
  me = await createTestUser();
  other = await createTestUser();
});

afterAll(async () => {
  await me?.cleanup();
  await other?.cleanup();
  await closeSql();
});

async function post<T>(body: unknown, token = me.token): Promise<{ status: number; data: T }> {
  const res = await itemsRoute.POST(req("POST", "/api/items", { token, body }));
  return { status: res.status, data: (await res.json()) as T };
}

async function list(query = "", token = me.token): Promise<Page<ItemSummary>> {
  const res = await itemsRoute.GET(req("GET", `/api/items${query}`, { token }));
  expect(res.status).toBe(200);
  return (await res.json()) as Page<ItemSummary>;
}

describe("autenticação", () => {
  it("recusa requisição sem token", async () => {
    const res = await itemsRoute.GET(req("GET", "/api/items"));
    expect(res.status).toBe(401);
  });

  it("recusa token inválido", async () => {
    const res = await itemsRoute.GET(req("GET", "/api/items", { token: "symb_naoexiste" }));
    expect(res.status).toBe(401);
  });

  it("recusa token revogado", async () => {
    const { token, apiToken } = await createToken(getSql(), me.id, "temporário");
    await revokeToken(getSql(), me.id, apiToken.id);
    const res = await itemsRoute.GET(req("GET", "/api/items", { token }));
    expect(res.status).toBe(401);
  });

  it("/api/me responde com o usuário do token", async () => {
    const res = await meRoute.GET(req("GET", "/api/me", { token: me.token }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ userId: me.id, via: "token" });
  });

  it("tokens não podem ser geridos com outro token", async () => {
    const res = await tokensRoute.POST(req("POST", "/api/tokens", { token: me.token, body: { name: "x" } }));
    expect(res.status).toBe(403);
  });
});

describe("itens", () => {
  it("salva um link e deduplica a mesma URL com parâmetros de rastreamento", async () => {
    const first = await post<CreateItemResult>({
      type: "link",
      url: "https://autora.substack.com/p/sobre-atencao?r=abc",
      title: "Sobre atenção",
      contentText: "Um ensaio sobre memória e atenção.",
      tags: ["Ensaios"],
    });
    expect(first.status).toBe(201);
    expect(first.data.deduped).toBe(false);
    expect(first.data.item.tags.map((t) => t.name)).toEqual(["Ensaios"]);

    const again = await post<CreateItemResult>({
      type: "link",
      url: "https://autora.substack.com/p/sobre-atencao?utm_source=email",
      description: "Descrição nova",
      note: "Reler",
      tags: ["ensaios", "Atenção"],
    });
    expect(again.status).toBe(200);
    expect(again.data.deduped).toBe(true);
    expect(again.data.item.id).toBe(first.data.item.id);
    expect(again.data.item.title).toBe("Sobre atenção"); // mantido
    expect(again.data.item.description).toBe("Descrição nova"); // preenchido
    expect(again.data.item.note).toBe("Reler");
    expect(again.data.item.tags.map((t) => t.name)).toEqual(["Atenção", "Ensaios"]); // sem duplicar "ensaios"
  });

  it("highlight cria/reaproveita o link da página e aparece no lookup", async () => {
    const url = "https://outra.substack.com/p/tempo";
    const h1 = await post<CreateItemResult>({ type: "highlight", url, text: "O tempo é a matéria da atenção.", pageTitle: "Tempo" });
    const h2 = await post<CreateItemResult>({ type: "highlight", url: `${url}?r=1`, text: "Segundo trecho." });
    expect(h1.status).toBe(201);
    expect(h1.data.item.parentId).toBeTruthy();
    expect(h2.data.item.parentId).toBe(h1.data.item.parentId);

    const parent = await itemRoute.GET(req("GET", "/", { token: me.token }), ctx({ id: h1.data.item.parentId! }));
    const parentItem = (await parent.json()) as Item;
    expect(parentItem.type).toBe("link");
    expect(parentItem.title).toBe("Tempo");
    expect(parentItem.children).toHaveLength(2);

    const res = await lookupRoute.GET(req("GET", `/api/items/lookup?url=${encodeURIComponent(url + "#x")}`, { token: me.token }));
    const body = await res.json();
    expect(body.item.id).toBe(parentItem.id);
    expect(body.highlightCount).toBe(2);
  });

  it("salva imagem e nota", async () => {
    const img = await post<CreateItemResult>({
      type: "image",
      imageUrl: "https://cdn.site.com/a.jpg",
      pageUrl: "https://site.com/galeria",
      alt: "Uma ponte",
    });
    expect(img.status).toBe(201);
    expect(img.data.item).toMatchObject({ type: "image", imageUrl: "https://cdn.site.com/a.jpg", parentId: null });

    const note = await post<CreateItemResult>({ type: "note", note: "Ideia solta" });
    expect(note.status).toBe(201);
    expect(note.data.item.note).toBe("Ideia solta");
  });

  it("limpa o HTML do artigo ao salvar", async () => {
    const { data } = await post<CreateItemResult>({
      type: "link",
      url: "https://limpo.com/a",
      contentHtml: '<p onclick="x()">oi</p><script>alert(1)</script><img src="https://a.com/i.png">',
    });
    const res = await itemRoute.GET(req("GET", "/", { token: me.token }), ctx({ id: data.item.id }));
    const item = (await res.json()) as Item;
    expect(item.contentHtml).not.toMatch(/script|onclick/);
    expect(item.contentHtml).toContain("<p>oi</p>");
  });

  it("valida o corpo", async () => {
    const bad = await post<{ error: { code: string } }>({ type: "link", url: "ftp://x" });
    expect(bad.status).toBe(400);
    expect(bad.data.error.code).toBe("validation_error");
  });

  it("recusa coleção inexistente sem salvar nada", async () => {
    const before = (await list("?limit=100")).items.length;
    const res = await post({ type: "note", note: "x", collectionIds: ["00000000-0000-0000-0000-000000000000"] });
    expect(res.status).toBe(400);
    expect((await list("?limit=100")).items.length).toBe(before);
  });

  it("edita nota e substitui tags; conteúdo novo volta o embedding para 'pending'", async () => {
    const { data } = await post<CreateItemResult>({ type: "note", note: "antes", tags: ["a", "b"] });
    await getSql()`update public.items set embedding_status = 'done' where id = ${data.item.id}`;

    const res = await itemRoute.PATCH(
      req("PATCH", "/", { token: me.token, body: { note: "depois", tags: ["c"] } }),
      ctx({ id: data.item.id }),
    );
    const item = (await res.json()) as Item;
    expect(res.status).toBe(200);
    expect(item.note).toBe("depois");
    expect(item.tags.map((t) => t.name)).toEqual(["c"]);
    expect(item.embeddingStatus).toBe("pending");
  });

  it("PATCH parcial não apaga os outros campos", async () => {
    const { data } = await post<CreateItemResult>({ type: "link", url: "https://parcial.com/a", title: "Título", note: "Nota" });
    const patchOnly = async (body: unknown) =>
      (await (await itemRoute.PATCH(req("PATCH", "/", { token: me.token, body }), ctx({ id: data.item.id }))).json()) as Item;

    let item = await patchOnly({ tags: ["x"] });
    expect(item).toMatchObject({ title: "Título", note: "Nota" });
    item = await patchOnly({ collectionIds: [] });
    expect(item).toMatchObject({ title: "Título", note: "Nota" });
    item = await patchOnly({ note: "Outra" });
    expect(item).toMatchObject({ title: "Título", note: "Outra" });
    item = await patchOnly({ note: "" });
    expect(item.note).toBeNull();
    expect(item.title).toBe("Título");
  });

  it("apaga item; id inexistente ou malformado dá 404", async () => {
    const { data } = await post<CreateItemResult>({ type: "note", note: "apagar" });
    const del = await itemRoute.DELETE(req("DELETE", "/", { token: me.token }), ctx({ id: data.item.id }));
    expect(del.status).toBe(204);
    const again = await itemRoute.GET(req("GET", "/", { token: me.token }), ctx({ id: data.item.id }));
    expect(again.status).toBe(404);
    const bad = await itemRoute.GET(req("GET", "/", { token: me.token }), ctx({ id: "nada" }));
    expect(bad.status).toBe(404);
  });

  it("isola usuários", async () => {
    const { data } = await post<CreateItemResult>({ type: "note", note: "secreta" });
    const res = await itemRoute.GET(req("GET", "/", { token: other.token }), ctx({ id: data.item.id }));
    expect(res.status).toBe(404);
    expect((await list("", other.token)).items).toHaveLength(0);
  });
});

describe("listagem (scroll infinito)", () => {
  it("pagina por cursor sem repetir nem pular itens", async () => {
    const sql = getSql();
    // 75 notas criadas na mesma transação: mesmo created_at, desempate pelo id.
    await sql`
      insert into public.items (user_id, type, note)
      select ${me.id}, 'note', 'lote ' || g from generate_series(1, 75) g
    `;
    const total = (await sql<{ c: number }[]>`select count(*)::int c from public.items where user_id = ${me.id}`)[0]!.c;

    const seen = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: Page<ItemSummary> = await list(`?limit=30${cursor ? `&cursor=${cursor}` : ""}`);
      for (const it of page.items) {
        expect(seen.has(it.id)).toBe(false);
        seen.add(it.id);
      }
      cursor = page.nextCursor;
      pages++;
    } while (cursor);

    expect(seen.size).toBe(total);
    expect(pages).toBe(Math.ceil(total / 30));
  });

  it("filtra por tipo", async () => {
    const page = await list("?type=highlight&limit=100");
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((i) => i.type === "highlight")).toBe(true);
  });

  it("recusa cursor inválido", async () => {
    const res = await itemsRoute.GET(req("GET", "/api/items?cursor=lixo", { token: me.token }));
    expect(res.status).toBe(400);
  });
});

describe("coleções e tags", () => {
  it("cria coleção, adiciona item, filtra e impede nome duplicado", async () => {
    const res = await collectionsRoute.POST(
      req("POST", "/api/collections", { token: me.token, body: { name: "Atenção", description: "sobre foco" } }),
    );
    const collection = (await res.json()) as Collection;
    expect(res.status).toBe(201);

    const dup = await collectionsRoute.POST(req("POST", "/api/collections", { token: me.token, body: { name: "atenção" } }));
    expect(dup.status).toBe(409);

    const { data } = await post<CreateItemResult>({ type: "note", note: "na coleção", collectionIds: [collection.id] });
    expect(data.item.collections).toEqual([{ id: collection.id, name: "Atenção" }]);

    const page = await list(`?collection=${collection.id}`);
    expect(page.items.map((i) => i.id)).toEqual([data.item.id]);

    const got = await collectionRoute.GET(req("GET", "/", { token: me.token }), ctx({ id: collection.id }));
    expect(((await got.json()) as Collection).itemCount).toBe(1);

    const renamed = await collectionRoute.PATCH(
      req("PATCH", "/", { token: me.token, body: { name: "Foco", coverItemId: data.item.id } }),
      ctx({ id: collection.id }),
    );
    expect(await renamed.json()).toMatchObject({ name: "Foco", coverItemId: data.item.id });

    const del = await collectionRoute.DELETE(req("DELETE", "/", { token: me.token }), ctx({ id: collection.id }));
    expect(del.status).toBe(204);
    // O item continua existindo.
    const item = await itemRoute.GET(req("GET", "/", { token: me.token }), ctx({ id: data.item.id }));
    expect(((await item.json()) as Item).collections).toEqual([]);
  });

  it("lista, renomeia e junta tags", async () => {
    await post({ type: "note", note: "t1", tags: ["filosofia"] });
    await post({ type: "note", note: "t2", tags: ["Philosophy", "filosofia"] });

    const tags = ((await (await tagsRoute.GET(req("GET", "/api/tags", { token: me.token }))).json()) as { tags: Tag[] })
      .tags;
    const filo = tags.find((t) => t.name === "filosofia")!;
    const phil = tags.find((t) => t.name === "Philosophy")!;
    expect(filo.itemCount).toBe(2);

    const conflictRes = await tagRoute.PATCH(
      req("PATCH", "/", { token: me.token, body: { name: "FILOSOFIA" } }),
      ctx({ id: phil.id }),
    );
    expect(conflictRes.status).toBe(409);

    const merged = await mergeRoute.POST(
      req("POST", "/api/tags/merge", { token: me.token, body: { sourceIds: [phil.id], targetId: filo.id } }),
    );
    expect(await merged.json()).toMatchObject({ id: filo.id, itemCount: 2 });

    const renamed = await tagRoute.PATCH(req("PATCH", "/", { token: me.token, body: { name: "Filosofia" } }), ctx({ id: filo.id }));
    expect(await renamed.json()).toMatchObject({ name: "Filosofia" });

    const page = await list(`?tag=${filo.id}&limit=100`);
    expect(page.items).toHaveLength(2);
  });
});

describe("busca de texto (base para a etapa e)", () => {
  it("o índice ignora acentos e maiúsculas", async () => {
    const sql = getSql();
    const rows = await sql`
      select id from public.items
      where user_id = ${me.id}
        and search_tsv @@ plainto_tsquery('simple', public.immutable_unaccent('MEMORIA'))
    `;
    expect(rows.length).toBeGreaterThan(0);
  });
});
