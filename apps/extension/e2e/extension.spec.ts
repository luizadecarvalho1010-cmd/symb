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
    const file = req.url?.startsWith("/p/") ? "substack-post.html" : req.url?.startsWith("/loja") ? "non-article.html" : null;
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(fixture(file));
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
