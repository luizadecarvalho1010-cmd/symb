import { expect, test, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import postgres from "postgres";

const EMAIL = process.env.E2E_EMAIL!;
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const SHOTS = process.env.E2E_SCREENSHOTS; // pasta para salvar capturas de tela (opcional)

test.describe.configure({ mode: "serial" });

let page: Page;
let token = "";
let images: Server;
const IMAGE_PORT = 3199;
const imageUrl = (n: number) => `http://localhost:${IMAGE_PORT}/img/${n}.svg`;

/** Imagens geradas localmente (o teste não depende da internet). */
function startImageServer() {
  const palettes = [["#c9d4c1", "#8fa58a"], ["#e6d6bf", "#c19a6b"], ["#cfd8e0", "#7d93a8"]];
  images = createServer((req, res) => {
    const n = Number(req.url?.match(/(\d+)/)?.[1] ?? 0) % palettes.length;
    const [a, b] = palettes[n]!;
    res.writeHead(200, { "content-type": "image/svg+xml" });
    res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${500 + n * 60}">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/><circle cx="560" cy="180" r="90" fill="#fff" opacity=".35"/></svg>`);
  }).listen(IMAGE_PORT);
}

async function shot(name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function magicLink(since: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${EMAIL}`)}`);
    const { messages } = (await res.json()) as { messages: { ID: string; Created: string }[] };
    const fresh = messages.find((m) => Date.parse(m.Created) >= since - 2000);
    if (fresh) {
      const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${fresh.ID}`)).json()) as { HTML: string; Text: string };
      const link = (msg.HTML || msg.Text).match(/href="([^"]+)"/)?.[1] ?? msg.Text.match(/https?:\/\/\S+/)?.[0];
      if (link) return link.replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("e-mail com o link não chegou");
}

async function apiPost(path: string, body: unknown) {
  const res = await page.request.post(path, { data: body, headers: { authorization: `Bearer ${token}` } });
  expect(res.ok(), await res.text()).toBe(true);
  return res.json();
}

test.beforeAll(async ({ browser }) => {
  const sql = postgres(process.env.DATABASE_URL!, { onnotice: () => {} });
  await sql`delete from auth.users where email = ${EMAIL}`;
  await sql.end();
  await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" }).catch(() => {});
  startImageServer();
  page = await browser.newPage();
});

test.afterAll(() => {
  images?.close();
});

test("redireciona para o login e entra por magic link", async () => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await shot("01-login");

  const since = Date.now();
  await page.getByPlaceholder("seu@email.com").fill(EMAIL);
  await page.getByRole("button", { name: "Receber link de acesso" }).click();
  await expect(page.getByText("Confira seu e-mail.")).toBeVisible();

  await page.goto(await magicLink(since));
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Sua biblioteca está vazia.")).toBeVisible();
});

test("e-mail que não é o dono não recebe link", async ({ browser }) => {
  const other = await browser.newPage();
  await other.goto("/login");
  await other.getByPlaceholder("seu@email.com").fill("intruso@exemplo.com");
  await other.getByRole("button", { name: "Receber link de acesso" }).click();
  await expect(other.getByText("Confira seu e-mail.")).toBeVisible(); // mesma resposta
  const res = await fetch(`${MAILPIT}/api/v1/search?query=to:intruso@exemplo.com`);
  expect(((await res.json()) as { messages: unknown[] }).messages).toHaveLength(0);
  await other.close();
});

test("cria uma nota pelo atalho N", async () => {
  await page.keyboard.press("n");
  await page.getByPlaceholder("O que você está pensando?").fill("Jardins são máquinas de atenção lenta.");
  await page.getByPlaceholder("Tags, separadas por vírgula").fill("jardins, atenção");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.locator('[data-item-type="note"]')).toHaveCount(1);
  await expect(page.getByText("Jardins são máquinas de atenção lenta.")).toBeVisible();
});

test("cria token em Configurações e usa na API", async () => {
  await page.goto("/settings");
  await page.getByLabel("Nome do token").fill("e2e");
  await page.getByRole("button", { name: "Criar token" }).click();
  token = (await page.getByTestId("new-token").textContent())!.trim();
  expect(token).toMatch(/^symb_/);
  await shot("05-settings");

  const me = await page.request.get("/api/me", { headers: { authorization: `Bearer ${token}` } });
  expect((await me.json()).via).toBe("token");
});

test("biblioteca mostra todos os tipos e carrega mais ao rolar", async () => {
  const link = await apiPost("/api/items", {
    type: "link",
    url: "https://exemplo.substack.com/p/a-economia-da-atencao",
    title: "A economia da atenção",
    siteName: "Notas de Campo",
    author: "Ana Exemplo",
    description: "Para onde vai o nosso foco quando tudo disputa por ele?",
    coverImageUrl: imageUrl(0),
    contentHtml:
      "<h2>I.</h2><p>Prestar atenção é a forma mais rara de generosidade.</p><script>alert(1)</script><p>Segundo parágrafo com <a href='https://a.com'>um link</a>.</p>",
    tags: ["atenção", "ensaios"],
  });
  await apiPost("/api/items", {
    type: "highlight",
    url: "https://exemplo.substack.com/p/a-economia-da-atencao?r=x",
    text: "Prestar atenção é a forma mais rara de generosidade.",
    note: "Conecta com a nota sobre jardins.",
  });
  await apiPost("/api/items", {
    type: "image",
    imageUrl: imageUrl(2),
    alt: "Uma paisagem",
    note: "Cor para a capa do caderno.",
  });
  if (SHOTS) {
    await apiPost("/api/items", {
      type: "highlight",
      url: "https://outro.substack.com/p/cartas",
      pageTitle: "Cartas a um jovem leitor",
      siteName: "Biblioteca Lenta",
      text: "Ler devagar é deixar que o texto leia você de volta.",
    });
    await page.goto("/");
    await shot("02a-library-mixed");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForTimeout(400); // deixa as transições de cor terminarem
    await shot("02b-library-dark");
    await page.emulateMedia({ colorScheme: "light" });
  }
  for (let i = 1; i <= 40; i++) {
    await apiPost("/api/items", { type: "note", note: `Nota de volume ${i}: uma ideia para testar o scroll.` });
  }
  expect(link.item.id).toBeTruthy();

  await page.goto("/");
  const cards = page.locator("[data-item-type]");
  await expect(cards).toHaveCount(30);
  await shot("02-library");
  await page.mouse.wheel(0, 20000);
  await expect.poll(() => cards.count()).toBeGreaterThan(40);

  await page.getByRole("link", { name: "Destaques" }).click();
  await expect(page).toHaveURL(/type=highlight/);
  await expect(cards).toHaveCount(SHOTS ? 2 : 1);
});

test("detalhe: lê o artigo limpo, edita nota, tags e coleção", async () => {
  await page.goto("/?type=link");
  await page.getByText("A economia da atenção").first().click();
  await expect(page).toHaveURL(/\/items\//);
  await expect(page.getByText("Prestar atenção é a forma mais rara de generosidade.").first()).toBeVisible();
  expect(await page.locator(".prose-reading script").count()).toBe(0);
  await expect(page.getByText("Destaques desta página (1)")).toBeVisible();

  const note = page.getByLabel("Sua nota");
  await note.fill("Reler antes de escrever sobre foco.");
  await note.blur();
  await expect(page.getByText("Salvo").first()).toBeVisible();

  await page.getByLabel("Adicionar tag").fill("economia");
  const tagged = page.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.request().postData()?.includes("economia") === true,
  );
  await page.getByLabel("Adicionar tag").press("Enter");
  await expect(page.getByRole("button", { name: "Remover tag economia" })).toBeVisible();
  await tagged;

  await page.getByRole("button", { name: "+ Nova coleção" }).click();
  await page.getByPlaceholder("Nome da coleção").fill("Foco");
  const linked = page.waitForResponse(
    (r) => r.request().method() === "PATCH" && r.request().postData()?.includes("collectionIds") === true,
  );
  await page.getByPlaceholder("Nome da coleção").press("Enter");
  await expect(page.getByRole("button", { name: "✓ Foco" })).toBeVisible();
  await linked;
  await shot("03-detail");

  await page.reload();
  await expect(page.getByLabel("Sua nota")).toHaveValue("Reler antes de escrever sobre foco.");
  await expect(page.getByRole("button", { name: "Remover tag economia" })).toBeVisible();
  await expect(page.getByRole("button", { name: "✓ Foco" })).toBeVisible();
});

test("coleções, tags e shuffle", async () => {
  await page.goto("/collections");
  await page.getByRole("link", { name: /Foco/ }).click();
  await expect(page.locator("[data-item-type]")).toHaveCount(1);
  await page.getByLabel("Descrição da coleção").fill("Textos sobre atenção e foco.");
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/api/collections/"));
  await page.getByLabel("Descrição da coleção").blur();
  await saved;
  await page.goto("/collections");
  await expect(page.getByText("Textos sobre atenção e foco.")).toBeVisible();
  await shot("06-collections");

  await page.goto("/tags");
  await expect(page.getByRole("link", { name: "atenção" })).toBeVisible();
  await page.getByLabel("Selecionar ensaios").check();
  await page.getByLabel("Selecionar economia").check();
  await page.getByRole("button", { name: "ensaios" }).click();
  await expect(page.getByRole("link", { name: "economia" })).toHaveCount(0);

  await page.goto("/shuffle");
  await expect(page.locator("[data-item-type]")).toHaveCount(6);
  await shot("04-shuffle");
});

test("busca: enquanto digita, sem acento, com trecho, filtros e parecidos", async () => {
  await apiPost("/api/items", {
    type: "link",
    url: "https://exemplo.com/jardins-lentos",
    title: "Jardins lentos",
    siteName: "Exemplo",
    contentText:
      "Um texto longo sobre jardins. ".repeat(10) +
      "No fim, o jardim lento é uma forma de resistência ao ruído da cidade. " +
      "Mais algumas frases para continuar. ".repeat(10),
  });

  await page.goto("/");
  const box = page.getByRole("searchbox", { name: "Buscar na biblioteca" });
  // O atalho só funciona depois que a página fica interativa.
  await expect(async () => {
    await page.keyboard.press("/");
    await expect(box).toBeFocused({ timeout: 500 });
  }).toPass();
  await box.pressSequentially("ATENCAO", { delay: 30 });
  await expect(page).toHaveURL(/\/search\?q=ATENCAO$/);
  await expect(page.getByTestId("search-count")).toHaveText(/\d+ resultados? para “ATENCAO”/);
  await expect(page.locator("mark", { hasText: /^atenção$/i }).first()).toBeVisible();
  // O título do artigo vem antes de notas e destaques.
  await expect(page.locator("[data-item-type]").first()).toContainText("A economia da atenção");
  if (SHOTS) {
    await page.waitForTimeout(300);
    await shot("07a-search-results");
    await page.setViewportSize({ width: 390, height: 760 });
    await page.waitForTimeout(300); // o campo já está aberto (veio do atalho)
    await shot("07b-search-mobile");
    await page.keyboard.press("Escape"); // limpa o campo
    await page.keyboard.press("Escape"); // fecha
    await page.setViewportSize({ width: 1360, height: 900 });
    await page.goto("/search?q=ATENCAO");
  }

  // Filtro de tipo mantém a busca.
  await page.getByRole("link", { name: "Destaques" }).click();
  await expect(page).toHaveURL(/q=ATENCAO&type=highlight|type=highlight.*q=ATENCAO/);
  await expect(page.locator("[data-item-type]")).toHaveCount(1);
  await expect(box).toHaveValue("ATENCAO");

  // Trecho do texto completo, com o termo marcado.
  await box.fill("resistencia");
  await expect(page).toHaveURL(/q=resistencia/);
  await page.getByRole("link", { name: "Buscar em tudo" }).click();
  await expect(page).toHaveURL(/\/search\?q=resistencia$/);
  await expect(page.getByRole("link", { name: "Tudo", exact: true })).toHaveClass(/bg-ink/);
  const snippet = page.getByTestId("search-snippet");
  await expect(snippet).toContainText("o jardim lento é uma forma de resistência ao ruído");
  await expect(snippet.locator("mark")).toHaveText("resistência");
  if (SHOTS) await page.waitForTimeout(300); // transição de cor dos filtros
  await shot("07-search");

  // Número exato e frase.
  await box.fill('"volume 3:"');
  await expect(page.getByTestId("search-count")).toHaveText("1 resultado para “\"volume 3:\"”");

  // Erro de digitação: mostra parecidos.
  await box.fill("generozidade");
  await expect(page.getByTestId("search-count")).toHaveText("Nada exato para “generozidade”. Parecidos:");
  await expect(page.locator("[data-item-type=highlight]").first()).toContainText("generosidade");

  // Esc limpa; a página vazia ensina a sintaxe.
  await box.press("Escape");
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByText("Busque em tudo o que você salvou.")).toBeVisible();
  await page.getByRole("link", { name: '"jardim lento"' }).click();
  await expect(page.locator("[data-item-type]")).toHaveCount(1);
});

test("ideias relacionadas e embaralhar a partir de um item (vetores sintéticos)", async () => {
  const { item: garden } = await apiPost("/api/items", {
    type: "note",
    note: "Jardim como abrigo: plantar devagar para escapar do barulho da cidade.",
  });

  // O indexador do navegador roda o worker de verdade; sem modelo disponível, ele avisa e não trava nada.
  await page.goto("/");
  await expect(page.getByTestId("embedding-sync")).toContainText("Não foi possível indexar", { timeout: 30_000 });

  // Vetores sintéticos: tudo que fala de jardim aponta para o mesmo lado; o resto, cada um para um lado.
  const dims = 384;
  const vec = (axis: number, jitter: number) => {
    const v = Array.from({ length: dims }, (_, i) => (i === axis ? 1 : 0) + (((i * 7 + jitter * 13) % 11) - 5) * 0.004);
    const n = Math.hypot(...v);
    return v.map((x) => x / n);
  };
  let other = 10;
  for (;;) {
    const res = await page.request.get("/api/embeddings/pending?limit=64", { headers: { authorization: `Bearer ${token}` } });
    const { model, items } = (await res.json()) as { model: string; items: { id: string; updatedAt: string; text: string }[] };
    if (!items.length) break;
    await apiPost("/api/embeddings", {
      model,
      items: items.map((it, i) => ({
        id: it.id,
        updatedAt: it.updatedAt,
        embedding: /jardi/i.test(it.text) ? vec(0, i) : vec(other++ % dims, i),
      })),
    });
  }

  await page.goto(`/items/${garden.id}`);
  const related = page.getByTestId("related-ideas");
  await expect(related).toContainText("Jardins lentos");
  await expect(related).not.toContainText("Nota de volume"); // abaixo do piso de similaridade
  await shot("08a-related-ideas");

  await page.getByRole("link", { name: "Embaralhar a partir daqui" }).click();
  await expect(page).toHaveURL(new RegExp(`/shuffle\\?from=${garden.id}`));
});

test("exporta JSON e Markdown", async () => {
  await page.goto("/settings");
  const [json] = await Promise.all([page.waitForEvent("download"), page.getByText("Baixar JSON").click()]);
  expect(json.suggestedFilename()).toMatch(/^symb-.*\.json$/);
  const [zip] = await Promise.all([page.waitForEvent("download"), page.getByText("Baixar Markdown (.zip)").click()]);
  expect(zip.suggestedFilename()).toMatch(/^symb-.*\.zip$/);
});

test("sair encerra a sessão", async () => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});
