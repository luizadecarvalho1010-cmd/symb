import { createServer, type Server } from "node:http";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CreateItemResult, Item } from "@symb/shared";
import { closeSql, getSql } from "@/lib/db";
import * as exportRoute from "@/app/api/export/route";
import * as itemsRoute from "@/app/api/items/route";
import * as itemRoute from "@/app/api/items/[id]/route";
import * as mediaRoute from "@/app/api/media/[...path]/route";
import { copyItemMedia, decodeDataUrl, readImage, sniffImageType, storageClient } from "@/server/media";
import { createTestUser, ctx, req } from "./helpers";

// PNG 1x1 transparente.
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const PNG = Buffer.from(PNG_B64, "base64");

describe("detecção de formato", () => {
  it("reconhece imagens pelos bytes", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(Buffer.from('<?xml version="1.0"?><svg xmlns="x"></svg>'))).toBe("image/svg+xml");
    expect(sniffImageType(Buffer.from("<html>oi</html>"))).toBeNull();
  });

  it("decodifica data URLs e recusa o que não é imagem", () => {
    expect(decodeDataUrl(`data:image/png;base64,${PNG_B64}`).contentType).toBe("image/png");
    expect(() => decodeDataUrl("data:text/html;base64,PGgxPg==")).toThrow();
  });
});

const hasStorage = Boolean(storageClient());

describe.skipIf(!hasStorage)("cópia de imagens no Storage", () => {
  type TestUser = Awaited<ReturnType<typeof createTestUser>>;
  let me: TestUser;
  let other: TestUser;
  let server: Server;
  const port = 3196;
  const remote = (p: string) => `http://localhost:${port}${p}`;

  beforeAll(async () => {
    me = await createTestUser();
    other = await createTestUser();
    server = createServer((rq, res) => {
      if (rq.url?.startsWith("/img")) return res.writeHead(200, { "content-type": "application/octet-stream" }).end(PNG);
      if (rq.url === "/pagina") return res.writeHead(200, { "content-type": "text/html" }).end("<html></html>");
      res.writeHead(404).end();
    }).listen(port);
  });

  afterAll(async () => {
    server?.close();
    await me?.cleanup();
    await other?.cleanup();
    await closeSql();
  });

  const post = async (body: unknown) => {
    const res = await itemsRoute.POST(req("POST", "/api/items", { token: me.token, body }));
    return { status: res.status, data: (await res.json()) as CreateItemResult & { error?: { message: string } } };
  };
  const getItem = async (id: string) =>
    (await (await itemRoute.GET(req("GET", "/", { token: me.token }), ctx({ id }))).json()) as Item;
  const media = (path: string, token = me.token) =>
    mediaRoute.GET(req("GET", `/api/media/${path}`, { token }), ctx({ path: path.split("/") }));

  it("imagem embutida (data:) é gravada na hora e servida só para o dono", async () => {
    const { status, data } = await post({ type: "image", imageData: `data:image/png;base64,${PNG_B64}`, alt: "pixel" });
    expect(status).toBe(201);
    const path = data.item.imagePath!;
    expect(path).toMatch(new RegExp(`^${me.id}/[0-9a-f]{64}\\.png$`));

    const res = await media(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);

    expect((await media(path, other.token)).status).toBe(404);
    expect((await media(`${me.id}/../${other.id}/x.png`)).status).toBe(404);
  });

  it("imagem por URL é copiada em segundo plano; a mesma imagem vira um arquivo só", async () => {
    const a = await post({ type: "image", imageUrl: remote("/img/a"), pageUrl: remote("/pagina") });
    const b = await post({ type: "image", imageUrl: remote("/img/b") });
    await copyItemMedia(getSql(), me.id, a.data.item.id);
    await copyItemMedia(getSql(), me.id, b.data.item.id);
    const [ia, ib] = [await getItem(a.data.item.id), await getItem(b.data.item.id)];
    expect(ia.imagePath).toBeTruthy();
    expect(ib.imagePath).toBe(ia.imagePath);

    // Apagar um mantém o arquivo; apagar o último remove.
    await itemRoute.DELETE(req("DELETE", "/", { token: me.token }), ctx({ id: ia.id }));
    expect(await readImage(ib.imagePath!)).not.toBeNull();
  });

  it("copia a capa de um link", async () => {
    const { data } = await post({ type: "link", url: remote("/pagina"), coverImageUrl: remote("/img/capa") });
    await copyItemMedia(getSql(), me.id, data.item.id);
    expect((await getItem(data.item.id)).coverImagePath).toMatch(/\.png$/);
  });

  it("falha ao baixar fica registrada, sem quebrar o item", async () => {
    const { data } = await post({ type: "image", imageUrl: remote("/nao-existe.png") });
    await copyItemMedia(getSql(), me.id, data.item.id);
    const item = await getItem(data.item.id);
    expect(item.imagePath).toBeNull();
    // A cópia automática (em segundo plano) também tenta: 1 ou 2 tentativas.
    expect(item.metadata.mediaError).toContain("404");
    expect(Number(item.metadata.mediaAttempts)).toBeGreaterThanOrEqual(1);
  });

  it("recusa endereço que não é imagem", async () => {
    const { data } = await post({ type: "image", imageUrl: remote("/pagina") });
    await copyItemMedia(getSql(), me.id, data.item.id);
    expect((await getItem(data.item.id)).metadata.mediaError).toMatch(/não é uma imagem/);
  });

  it("a exportação Markdown inclui as imagens", async () => {
    const res = await exportRoute.GET(req("GET", "/api/export?format=markdown", { token: me.token }));
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const mediaFiles = Object.keys(files).filter((n) => n.startsWith("symb/midia/"));
    expect(mediaFiles.length).toBeGreaterThanOrEqual(1);
    const withImage = Object.entries(files).find(([n, f]) => n.startsWith("symb/itens/") && strFromU8(f).includes("](../midia/"));
    expect(withImage).toBeTruthy();
  });

  it("apagar o último item que usa a imagem remove o arquivo", async () => {
    const { data } = await post({ type: "image", imageData: `data:image/png;base64,${PNG_B64}` });
    const sql = getSql();
    const path = data.item.imagePath;
    const ids = await sql<{ id: string }[]>`
      select id from public.items where user_id = ${me.id} and (image_path = ${path} or cover_image_path = ${path})`;
    for (const { id } of ids) await itemRoute.DELETE(req("DELETE", "/", { token: me.token }), ctx({ id }));
    expect(await readImage(data.item.imagePath!)).toBeNull();
  });
});
