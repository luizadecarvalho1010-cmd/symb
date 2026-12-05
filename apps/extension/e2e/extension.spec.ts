import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from "@playwright/test";
import postgres from "postgres";
import { APP_PORT } from "../playwright.config";

// Código dentro de worker.evaluate roda no service worker da extensão, onde `chrome` existe.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const chrome: any;

const here = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION = path.resolve(here, "../.output/chrome-mv3");
const APP = `http://localhost:${APP_PORT}`;
const PAGES_PORT = 3198;
const PAGES = `http://localhost:${PAGES_PORT}`;
const SHOTS = process.env.E2E_SCREENSHOTS;
const EMAIL = "e2e-extensao@symb.test";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let worker: Worker;
let extensionId: string;
let pages: Server;
let token: string;
let sql: postgres.Sql;

/** Páginas de teste (as mesmas fixtures dos testes do extrator). */
function startPageServer() {
  const fixture = (name: string) => readFileSync(path.resolve(here, `../test/fixtures/${name}`), "utf8");
  pages = createServer((req, res) => {
    if (req.url === "/img/jardim.png") return res.writeHead(200, { "content-type": "image/png" }).end(PNG);
    if (req.url === "/galeria") {
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html>
        <html lang="pt"><head><title>Galeria de jardins</title></head><body>
        <figure><img id="remota" src="/img/jardim.png" width="200" height="120" alt=""><figcaption>Um jardim que ninguém apressa.</figcaption></figure>
        <img id="embutida" src="data:image/png;base64,${PNG.toString("base64")}" alt="Ponto verde" width="40" height="40">
        </body></html>`);
    }
    const file = req.url?.startsWith("/p/") ? "substack-post.html" : req.url?.startsWith("/loja") ? "non-article.html" : null;
    if (!file) return res.writeHead(404).end();
    let html = fixture(file);
    // Os posts apontam todos para o mesmo endereço canônico; este é um post diferente.
    if (req.url === "/p/um-post-novo") html = html.replaceAll("a-economia-da-atencao", "um-post-novo");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
  }).listen(PAGES_PORT);
}

async function api<T>(p: string): Promise<T> {
  const res = await fetch(`${APP}${p}`, { headers: { authorization: `Bearer ${token}` } });
  return (await res.json()) as T;
}

async function tabIdFor(urlPrefix: string): Promise<number> {
  return worker.evaluate(async (prefix) => {
    const tabs = await chrome.tabs.query({});
    // Sem a permissão "tabs" (que a extensão não pede), o Chrome esconde o endereço de
    // páginas internas: a aba chrome:// é a única sem url visível.
    const internal = prefix.startsWith("chrome:");
    return tabs.find((t: { url?: string }) => (internal ? !t.url : t.url?.startsWith(prefix)))!.id!;
  }, urlPrefix);
}

async function openPopupFor(urlPrefix: string): Promise<Page> {
  const tabId = await tabIdFor(urlPrefix);
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 380, height: 600 });
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tabId=${tabId}`);
  return popup;
}

test.beforeAll(async () => {
  // Usuário e token de teste, criados direto no banco local.
  sql = postgres(process.env.DATABASE_URL!, { onnotice: () => {} });
  await sql`delete from auth.users where email = ${EMAIL}`;
  const userId = randomUUID();
  await sql`insert into auth.users (id, email) values (${userId}, ${EMAIL})`;
  token = `symb_${randomBytes(32).toString("base64url")}`;
  await sql`
    insert into public.api_tokens (user_id, name, token_prefix, token_hash)
    values (${userId}, 'e2e extensão', ${token.slice(0, 11)}, ${createHash("sha256").update(token).digest("hex")})`;

  startPageServer();
  context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  extensionId = new URL(worker.url()).host;
});

test.afterAll(async () => {
  await context?.close();
  pages?.close();
  await sql?.end();
});

test("abre as opções na instalação e conecta ao app", async () => {
  // Na instalação a extensão abre as opções sozinha; a aba leva um instante para ganhar o endereço.
  await expect.poll(() => context.pages().some((p) => p.url().includes("options.html"))).toBe(true);
  const options = context.pages().find((p) => p.url().includes("options.html"))!;
  await options.getByPlaceholder("https://symb.vercel.app ou http://localhost:3000").fill(`${APP}/`);
  await options.getByPlaceholder("symb_…").fill("token-errado");
  await options.getByRole("button", { name: "Salvar e testar" }).click();
  await expect(options.getByRole("alert")).toContainText("começa com symb_");

  await options.getByPlaceholder("symb_…").fill(token);
  await options.getByRole("button", { name: "Salvar e testar" }).click();
  await expect(options.getByRole("status")).toContainText(`Conectado como ${EMAIL}`);
  await options.close();
});

test("salva um post do Substack com texto completo, nota, tags e coleção", async () => {
  const article = await context.newPage();
  await article.goto(`${PAGES}/p/a-economia-da-atencao?r=abc&utm_source=email`);

  const popup = await openPopupFor(PAGES);
  await expect(popup.getByLabel("Título")).toHaveValue("A economia da atenção");
  await expect(popup.getByText(/Notas de Campo · Ana Exemplo · \d+ min de leitura/)).toBeVisible();
  await expect(popup.getByLabel("Nota")).toBeFocused();

  await popup.getByLabel("Nota").fill("Base para o ensaio sobre foco.");
  await popup.getByLabel("Adicionar tag").fill("atenção");
  await popup.getByLabel("Adicionar tag").press("Enter");
  await popup.getByLabel("Adicionar tag").fill("ensaios,");
  await popup.getByRole("button", { name: "+ Nova" }).click();
  await popup.getByPlaceholder("Nome da coleção").fill("Leituras");
  await popup.getByPlaceholder("Nome da coleção").press("Enter");
  await expect(popup.getByRole("button", { name: "✓ Leituras" })).toBeVisible();
  if (SHOTS) await popup.screenshot({ path: `${SHOTS}/ext-popup.png` });

  await popup.keyboard.press("Control+Enter");
  await expect(popup.getByText("Salvo", { exact: true })).toBeVisible();
  if (SHOTS) await popup.screenshot({ path: `${SHOTS}/ext-saved.png` });

  // Confere no app: URL canônica, texto completo, sem lixo do Substack.
  const { item } = await api<{ item: { id: string } | null }>(
    `/api/items/lookup?url=${encodeURIComponent("https://notasdecampo.substack.com/p/a-economia-da-atencao")}`,
  );
  const full = await api<{
    note: string; contentText: string; contentHtml: string; author: string; siteName: string;
    tags: { name: string }[]; collections: { name: string }[]; metadata: { readingMinutes: number; savedWith: string };
  }>(`/api/items/${item!.id}`);
  expect(full.note).toBe("Base para o ensaio sobre foco.");
  expect(full.tags.map((t) => t.name).sort()).toEqual(["atenção", "ensaios"]);
  expect(full.collections.map((c) => c.name)).toEqual(["Leituras"]);
  expect(full.contentText).toContain("Parágrafo 5:");
  expect(full.contentHtml).toContain("<h2>Um jardim lento</h2>");
  expect(full.contentText).not.toContain("Assine para receber");
  expect(full).toMatchObject({ author: "Ana Exemplo", siteName: "Notas de Campo" });
  expect(full.metadata).toMatchObject({ savedWith: "extension" });
  await article.close();
});

test("reabrir mostra 'já salvo' e atualizar substitui as tags", async () => {
  const article = await context.newPage();
  await article.goto(`${PAGES}/p/a-economia-da-atencao`);
  const popup = await openPopupFor(PAGES);
  await expect(popup.getByTestId("already-saved")).toBeVisible();
  await expect(popup.getByLabel("Nota")).toHaveValue("Base para o ensaio sobre foco.");
  await popup.getByRole("button", { name: "Remover tag ensaios" }).click();
  await popup.getByRole("button", { name: "Atualizar" }).click();
  await expect(popup.getByText("Atualizado")).toBeVisible();

  const { item } = await api<{ item: { tags: { name: string }[] } }>(
    `/api/items/lookup?url=${encodeURIComponent("https://notasdecampo.substack.com/p/a-economia-da-atencao")}`,
  );
  expect(item.tags.map((t) => t.name)).toEqual(["atenção"]);
  const all = await api<{ items: unknown[] }>("/api/items?type=link");
  expect(all.items).toHaveLength(1); // não duplicou
  await article.close();
});

test("página que não é artigo salva só o link e os metadados", async () => {
  const shop = await context.newPage();
  await shop.goto(`${PAGES}/loja`);
  const popup = await openPopupFor(`${PAGES}/loja`);
  await expect(popup.getByText("Não parece um artigo")).toBeVisible();
  await popup.getByRole("button", { name: "Salvar" }).click();
  await expect(popup.getByText("Salvo", { exact: true })).toBeVisible();
  await shop.close();
});

test("páginas internas do navegador não podem ser salvas", async () => {
  const internal = await context.newPage();
  await internal.goto("chrome://version");
  const popup = await openPopupFor("chrome://version");
  await expect(popup.getByText("O navegador não deixa salvar esta página.")).toBeVisible();
  await internal.close();
});

test("sem conexão, guarda na fila e envia depois", async () => {
  // Aponta a extensão para um endereço onde nada responde.
  await worker.evaluate(async () => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: { ...settings, appUrl: "http://localhost:3197" } });
  });
  const article = await context.newPage();
  await article.goto(`${PAGES}/p/outro-post-offline`);
  const popup = await openPopupFor(`${PAGES}/p/outro-post-offline`);
  await popup.getByLabel("Nota").fill("Salva offline");
  await popup.getByRole("button", { name: "Salvar" }).click();
  await expect(popup.getByText("Guardado para enviar depois")).toBeVisible();
  const queued = await worker.evaluate(async () => ((await chrome.storage.local.get("queue")).queue as unknown[]).length);
  expect(queued).toBe(1);

  // Volta a conexão: nas opções aparece o pendente; "Enviar agora" entrega.
  await worker.evaluate(async (app) => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: { ...settings, appUrl: app } });
  }, APP);
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await expect(options.getByText("Aguardando envio (1)")).toBeVisible();
  await options.getByRole("button", { name: "Enviar agora" }).click();
  await expect(options.getByText(/Aguardando envio/)).toHaveCount(0);

  const notes = await api<{ items: { note: string | null }[] }>("/api/items?type=link");
  expect(notes.items.some((i) => i.note === "Salva offline")).toBe(true);
});

// ---------------------------------------------------------------------------
// Destaques e imagens
// ---------------------------------------------------------------------------

/** Seleciona na página o trecho de texto indicado (como se a pessoa arrastasse o mouse). */
async function selectText(page: Page, needle: string) {
  await page.evaluate((n) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const at = node.data.indexOf(n);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + n.length);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      return;
    }
    throw new Error(`texto não encontrado: ${n}`);
  }, needle);
}

/** Simula o clique num item do menu de contexto (os testes não conseguem abrir o menu nativo). */
async function clickMenu(urlPrefix: string, info: Record<string, unknown>) {
  const tabId = await tabIdFor(urlPrefix);
  await worker.evaluate(
    async ([id, menuInfo]) => {
      const tab = await chrome.tabs.get(id);
      await (globalThis as unknown as { __symbHandleMenu: (i: unknown, t: unknown) => Promise<void> }).__symbHandleMenu(
        { frameId: 0, ...menuInfo },
        tab,
      );
    },
    [tabId, info] as const,
  );
}

type FullItem = {
  id: string; type: string; note: string | null; parentId: string | null; highlightText: string | null;
  highlightContext: string | null; imageAlt: string | null; imagePath: string | null; url: string | null;
  tags: { name: string }[]; metadata: Record<string, unknown>; parent: { id: string; title: string | null } | null;
};

test("popup com texto selecionado salva um destaque ligado à página", async () => {
  const before = await api<{ item: FullItem }>(
    `/api/items/lookup?url=${encodeURIComponent("https://notasdecampo.substack.com/p/a-economia-da-atencao")}`,
  );
  const article = await context.newPage();
  await article.goto(`${PAGES}/p/a-economia-da-atencao`);
  await selectText(article, "o que fazemos com ela molda aquilo em que nos tornamos");

  const popup = await openPopupFor(`${PAGES}/p/a-economia-da-atencao`);
  await expect(popup.getByTestId("selection-quote")).toHaveText("o que fazemos com ela molda aquilo em que nos tornamos");
  await expect(popup.getByTestId("already-saved")).toBeVisible();
  await expect(popup.getByLabel("Nota")).toHaveValue(""); // a nota da página não vira nota do destaque
  await popup.getByLabel("Nota").fill("A frase central do texto.");
  await popup.getByLabel("Adicionar tag").fill("citações");
  await popup.getByLabel("Adicionar tag").press("Enter");
  if (SHOTS) await popup.screenshot({ path: `${SHOTS}/ext-popup-highlight.png` });
  await popup.getByRole("button", { name: "Salvar destaque" }).click();
  await expect(popup.getByText("Destaque salvo")).toBeVisible();

  const { items } = await api<{ items: FullItem[] }>("/api/items?type=highlight");
  expect(items).toHaveLength(1);
  const h = await api<FullItem>(`/api/items/${items[0]!.id}`);
  expect(h.highlightText).toBe("o que fazemos com ela molda aquilo em que nos tornamos");
  expect(h.highlightContext).toContain("Quando lemos devagar");
  expect(h.note).toBe("A frase central do texto.");
  expect(h.tags.map((t) => t.name)).toEqual(["citações"]);
  expect(h.parent?.title).toBe("A economia da atenção");
  expect(h.metadata).toMatchObject({ savedWith: "extension", prefix: expect.stringContaining("a atenção é um recurso") });

  // A página original continua com a nota e as tags dela.
  const page = await api<FullItem>(`/api/items/${h.parentId}`);
  expect(page.note).toBe(before.item.note);

  // Trocar para "página inteira" volta a mostrar a nota da página.
  await article.bringToFront();
  const again = await openPopupFor(`${PAGES}/p/a-economia-da-atencao`);
  await expect(again.getByTestId("already-saved")).toContainText("1 destaque");
  await again.getByRole("button", { name: "Salvar a página inteira em vez do trecho" }).click();
  await expect(again.getByTestId("selection-quote")).toHaveCount(0);
  await expect(again.getByLabel("Nota")).toHaveValue(before.item.note!);
  await expect(again.getByRole("button", { name: "Atualizar" })).toBeVisible();
  await article.close();
});

test("menu 'Salvar destaque': salva a página junto, cartão para nota e tags, desfazer", async () => {
  const article = await context.newPage();
  await article.goto(`${PAGES}/p/um-post-novo`);
  await selectText(article, "Quando lemos devagar, o texto ganha espaço para responder.");
  await clickMenu(`${PAGES}/p/um-post-novo`, {
    menuItemId: "symb-save-selection",
    selectionText: "Quando lemos devagar, o texto ganha espaço para responder.",
  });

  const card = article.locator("symb-overlay");
  await expect(card.getByText("Destaque salvo")).toBeVisible();
  await expect(card.locator("blockquote")).toHaveText("Quando lemos devagar, o texto ganha espaço para responder.");
  await card.getByLabel("Nota").fill("Ler devagar como método.");
  await card.getByLabel("Tags").fill("leitura, método");
  if (SHOTS) {
    await article.bringToFront(); // em aba de fundo a animação de entrada fica parada
    await article.waitForTimeout(300);
    await article.screenshot({ path: `${SHOTS}/ext-overlay-highlight.png` });
  }
  await card.getByRole("button", { name: "Concluir" }).click();
  await expect(card).toHaveCount(0);

  const { items } = await api<{ items: FullItem[] }>("/api/items?type=highlight");
  const h = await api<FullItem>(`/api/items/${items.find((i) => i.highlightText?.startsWith("Quando lemos"))!.id}`);
  expect(h.note).toBe("Ler devagar como método.");
  expect(h.tags.map((t) => t.name).sort()).toEqual(["leitura", "método"]);
  // A página de origem foi salva com o texto completo.
  const page = await api<{ contentText: string }>(`/api/items/${h.parentId}`);
  expect(page.contentText).toContain("Parágrafo 5:");

  // Desfazer apaga o destaque e a página criada junto com ele.
  await selectText(article, "Parágrafo 4");
  await clickMenu(`${PAGES}/p/um-post-novo`, { menuItemId: "symb-save-selection", selectionText: "Parágrafo 4" });
  await card.getByRole("button", { name: "Desfazer" }).click();
  await expect(card.getByText("Destaque removido")).toBeVisible();
  const after = await api<{ items: FullItem[] }>("/api/items?type=highlight");
  expect(after.items.some((i) => i.highlightText === "Parágrafo 4")).toBe(false);
  expect((await api<FullItem>(`/api/items/${h.parentId}`)).id).toBe(h.parentId); // já existia: fica
  await article.close();
});

test("menu 'Salvar imagem': copia a imagem para o Storage, com legenda e página de origem", async () => {
  const gallery = await context.newPage();
  await gallery.goto(`${PAGES}/galeria`);
  await clickMenu(`${PAGES}/galeria`, { menuItemId: "symb-save-image", srcUrl: `${PAGES}/img/jardim.png` });
  const card = gallery.locator("symb-overlay");
  await expect(card.getByText("Imagem salva")).toBeVisible();
  if (SHOTS) await gallery.screenshot({ path: `${SHOTS}/ext-overlay-image.png` });
  await card.getByRole("button", { name: "Concluir" }).click();

  const { items } = await api<{ items: FullItem[] }>("/api/items?type=image");
  const remote = items.find((i) => i.imageAlt === "Um jardim que ninguém apressa.")!;
  expect(remote.url).toBe(`${PAGES}/galeria`);
  // A cópia acontece logo depois da resposta.
  await expect.poll(async () => (await api<FullItem>(`/api/items/${remote.id}`)).imagePath, { timeout: 15_000 }).toMatch(/\.png$/);
  const media = await fetch(`${APP}/api/media/${(await api<FullItem>(`/api/items/${remote.id}`)).imagePath}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(media.status).toBe(200);
  expect(Buffer.from(await media.arrayBuffer()).equals(PNG)).toBe(true);

  // Imagem embutida na página (data:): vai o conteúdo, guardado na hora. Depois, desfaz.
  const dataSrc = await gallery.locator("#embutida").getAttribute("src");
  await clickMenu(`${PAGES}/galeria`, { menuItemId: "symb-save-image", srcUrl: dataSrc });
  await expect(card.getByText("Imagem salva")).toBeVisible();
  const embedded = (await api<{ items: FullItem[] }>("/api/items?type=image")).items.find((i) => i.imageAlt === "Ponto verde")!;
  expect((await api<FullItem>(`/api/items/${embedded.id}`)).imagePath).toMatch(/\.png$/);
  await card.getByRole("button", { name: "Desfazer" }).click();
  await expect(card.getByText("Imagem removida")).toBeVisible();
  const left = (await api<{ items: FullItem[] }>("/api/items?type=image")).items;
  expect(left.map((i) => i.id)).toEqual([remote.id]);
  await gallery.close();
});
