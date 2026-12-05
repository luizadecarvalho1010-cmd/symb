import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CreateItemResult, ItemSummary } from "@symb/shared";
import { closeSql, getSql } from "@/lib/db";
import * as exportRoute from "@/app/api/export/route";
import * as itemsRoute from "@/app/api/items/route";
import * as shuffleRoute from "@/app/api/shuffle/route";
import { createCollection } from "@/server/collections";
import { slugify } from "@/server/export";
import { createTestUser, req } from "./helpers";

type TestUser = Awaited<ReturnType<typeof createTestUser>>;
let me: TestUser;
let empty: TestUser;
let linkId: string;

beforeAll(async () => {
  me = await createTestUser();
  empty = await createTestUser();
  const col = await createCollection(getSql(), me.id, { name: "Ensaios bons" });
  const save = async (body: unknown) =>
    (await (await itemsRoute.POST(req("POST", "/api/items", { token: me.token, body }))).json()) as CreateItemResult;

  const link = await save({
    type: "link",
    url: "https://autora.substack.com/p/atencao",
    title: "Sobre a atenção: um ensaio",
    contentHtml: "<h2>Parte 1</h2><p>Prestar <strong>atenção</strong> é amar.</p>",
    note: "Reler \"devagar\"",
    tags: ["Filosofia", "foco"],
    collectionIds: [col.id],
  });
  linkId = link.item.id;
  await save({ type: "highlight", url: "https://autora.substack.com/p/atencao", text: "Linha 1\nLinha 2" });
  await save({ type: "image", imageUrl: "https://cdn.x.com/a.png", alt: "ponte" });
  await save({ type: "note", note: "Uma ideia solta sobre jardins e memória" });
});

afterAll(async () => {
  await me?.cleanup();
  await empty?.cleanup();
  await closeSql();
});

describe("exportação", () => {
  it("JSON válido com todos os itens, coleções e tags", async () => {
    const res = await exportRoute.GET(req("GET", "/api/export?format=json", { token: me.token }));
    expect(res.headers.get("content-disposition")).toMatch(/symb-\d{4}-\d{2}-\d{2}\.json/);
    const data = JSON.parse(await res.text());
    expect(data.format).toBe("symb-export");
    expect(data.items).toHaveLength(4);
    expect(data.collections.map((c: { name: string }) => c.name)).toEqual(["Ensaios bons"]);
    const link = data.items.find((i: { id: string }) => i.id === linkId);
    expect(link.contentHtml).toContain("<strong>");
    expect(link.tags).toEqual(["Filosofia", "foco"]);
  });

  it("JSON de biblioteca vazia continua válido", async () => {
    const res = await exportRoute.GET(req("GET", "/api/export", { token: empty.token }));
    expect(JSON.parse(await res.text()).items).toEqual([]);
  });

  it("Markdown: zip com um arquivo por item e por coleção, com links entre eles", async () => {
    const res = await exportRoute.GET(req("GET", "/api/export?format=markdown", { token: me.token }));
    expect(res.headers.get("content-type")).toBe("application/zip");
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const names = Object.keys(files);
    expect(names).toContain("symb/LEIA-ME.md");
    const itemFiles = names.filter((n) => n.startsWith("symb/itens/"));
    expect(itemFiles).toHaveLength(4);

    const linkFile = itemFiles.find((n) => n.includes("sobre-a-atencao-um-ensaio"))!;
    const md = strFromU8(files[linkFile]!);
    expect(md).toContain('title: "Sobre a atenção: um ensaio"');
    expect(md).toContain('tags: ["Filosofia", "foco"]');
    expect(md).toContain("## Parte 1");
    expect(md).toContain("**atenção**");
    expect(md).toContain('Reler "devagar"');

    const highlight = strFromU8(files[itemFiles.find((n) => n.includes("linha-1"))!]!);
    expect(highlight).toContain("> Linha 1\n> Linha 2");
    const linkBase = linkFile.replace("symb/itens/", "").replace(/\.md$/, "");
    expect(highlight).toContain(`parent: "[[${linkBase}]]"`);

    const collection = strFromU8(files["symb/colecoes/ensaios-bons.md"]!);
    expect(collection).toContain(`[[${linkBase}|`);
  });

  it("slugify remove acentos e símbolos", () => {
    expect(slugify("Ação & Reação: um ensaio!")).toBe("acao-reacao-um-ensaio");
  });
});

describe("shuffle", () => {
  it("devolve itens aleatórios respeitando n e o tipo", async () => {
    const res = await shuffleRoute.GET(req("GET", "/api/shuffle?n=2", { token: me.token }));
    const { items } = (await res.json()) as { items: ItemSummary[] };
    expect(items).toHaveLength(2);
    const notes = (await (await shuffleRoute.GET(req("GET", "/api/shuffle?type=note", { token: me.token }))).json()) as {
      items: ItemSummary[];
    };
    expect(notes.items.map((i) => i.type)).toEqual(["note"]);
  });
});
