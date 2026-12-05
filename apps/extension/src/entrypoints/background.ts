import type { Tag } from "@symb/shared";
import { browser, type Browser } from "wxt/browser";
import { apiRequest, ApiError } from "@/lib/api";
import type { OverlayState, RuntimeMessage, RuntimeReply } from "@/lib/messages";
import { flushQueue } from "@/lib/queue";
import {
  extractFromTab,
  fallbackPage,
  imageInfoFromTab,
  saveHighlight,
  saveImage,
  saveLink,
  selectionFromTab,
  type CaptureResult,
} from "@/lib/save";
import { getSettings, type Settings } from "@/lib/settings";

const MENU_SAVE_PAGE = "symb-save-page";
const MENU_SAVE_LINK = "symb-save-link";
const MENU_SAVE_SELECTION = "symb-save-selection";
const MENU_SAVE_IMAGE = "symb-save-image";
const ALARM_FLUSH = "symb-flush-queue";

type MenuInfo = Pick<
  Browser.contextMenus.OnClickData,
  "menuItemId" | "linkUrl" | "srcUrl" | "selectionText" | "frameId" | "pageUrl"
>;
type MenuTab = { id?: number; url?: string; title?: string };

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    await browser.contextMenus.removeAll();
    browser.contextMenus.create({ id: MENU_SAVE_PAGE, title: "Salvar esta página no symb", contexts: ["page"] });
    browser.contextMenus.create({ id: MENU_SAVE_SELECTION, title: "Salvar destaque no symb", contexts: ["selection"] });
    browser.contextMenus.create({ id: MENU_SAVE_IMAGE, title: "Salvar imagem no symb", contexts: ["image"] });
    browser.contextMenus.create({ id: MENU_SAVE_LINK, title: "Salvar link no symb", contexts: ["link"] });
    await browser.alarms.create(ALARM_FLUSH, { periodInMinutes: 1 });
    if (reason === "install" && !(await getSettings())) await browser.runtime.openOptionsPage();
  });

  browser.runtime.onStartup.addListener(() => void flushQueue());
  browser.alarms.onAlarm.addListener((alarm) => alarm.name === ALARM_FLUSH && void flushQueue());
  browser.contextMenus.onClicked.addListener((info, tab) => void handleMenu(info, tab));

  // Pedidos do cartão de confirmação na página.
  browser.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
    if (typeof message?.type !== "string" || !message.type.startsWith("symb:")) return false;
    handleMessage(message).then(sendResponse, (err: unknown) =>
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) } satisfies RuntimeReply),
    );
    return true; // resposta assíncrona
  });

  // Os testes automatizados não conseguem clicar no menu de contexto: chamam isto direto.
  Object.assign(globalThis, { __symbHandleMenu: handleMenu });
});

async function handleMenu(info: MenuInfo, tab?: MenuTab) {
  const settings = await getSettings();
  if (!settings) return browser.runtime.openOptionsPage();
  const tabId = tab?.id;
  try {
    switch (info.menuItemId) {
      case MENU_SAVE_PAGE: {
        if (tabId === undefined) return;
        const page = (await extractFromTab(tabId)) ?? fallbackPage(tab ?? {});
        if (!page) throw new Error("Esta página não pode ser salva");
        const result = await saveLink(settings, page);
        await flash(tabId, result.status === "queued" ? "…" : "✓", "#4f6b55");
        return;
      }
      case MENU_SAVE_LINK: {
        const page = info.linkUrl ? fallbackPage({ url: info.linkUrl, title: info.selectionText }) : null;
        if (!page) throw new Error("Link inválido");
        const result = await saveLink(settings, page);
        if (tabId !== undefined) await flash(tabId, result.status === "queued" ? "…" : "✓", "#4f6b55");
        return;
      }
      case MENU_SAVE_SELECTION:
        if (tabId === undefined) return;
        return await captureHighlight(settings, info, tab!, tabId);
      case MENU_SAVE_IMAGE:
        if (tabId === undefined || !info.srcUrl) return;
        return await captureImage(settings, info, tab!, tabId);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("symb:", message);
    if (tabId === undefined) return;
    if (!(await overlay(tabId, { kind: "error", message }))) await flash(tabId, "!", "#a4493d");
  }
}

async function captureHighlight(settings: Settings, info: MenuInfo, tab: MenuTab, tabId: number) {
  const shown = await overlay(tabId, { kind: "saving", what: "highlight" });
  const [selection, extracted] = await Promise.all([
    selectionFromTab(tabId, info.frameId, info.selectionText),
    extractFromTab(tabId),
  ]);
  // Sem acesso à página (ex.: visualizador de PDF): fica o texto que o menu informa.
  const text = selection ?? (info.selectionText ? { text: info.selectionText.trim(), context: null, prefix: "", suffix: "" } : null);
  const page = extracted ?? fallbackPage({ url: tab.url ?? info.pageUrl, title: tab.title });
  if (!text?.text || !page) throw new Error("Não foi possível ler o trecho selecionado");
  const result = await saveHighlight(settings, page, text);
  await report(settings, tabId, shown, result, "highlight", { snippet: text.text });
}

async function captureImage(settings: Settings, info: MenuInfo, tab: MenuTab, tabId: number) {
  const srcUrl = info.srcUrl!;
  const shown = await overlay(tabId, { kind: "saving", what: "image" });
  const [imageInfo, page] = await Promise.all([imageInfoFromTab(tabId, srcUrl, info.frameId), extractFromTab(tabId)]);
  const result = await saveImage(
    settings,
    {
      srcUrl,
      pageUrl: page?.url ?? tab.url ?? info.pageUrl,
      pageTitle: page?.title ?? tab.title,
      siteName: page?.siteName,
    },
    imageInfo,
  );
  await report(settings, tabId, shown, result, "image", { imageSrc: srcUrl.startsWith("blob:") ? null : srcUrl });
}

/** Mostra o resultado no cartão (ou, onde não dá para mostrar nada na página, no ícone). */
async function report(
  settings: Settings,
  tabId: number,
  overlayShown: boolean,
  result: CaptureResult,
  what: "highlight" | "image",
  preview: { snippet?: string; imageSrc?: string | null },
) {
  if (!overlayShown) return flash(tabId, result.status === "queued" ? "…" : "✓", "#4f6b55");
  if (result.status === "queued") return void overlay(tabId, { kind: "queued", what });
  const tags = await apiRequest<{ tags: Tag[] }>(settings, "/api/tags").catch(() => ({ tags: [] }));
  await overlay(tabId, {
    kind: "saved",
    what,
    itemId: result.item.id,
    undoIds: [result.item.id, ...(result.createdParentId ? [result.createdParentId] : [])],
    tagSuggestions: tags.tags.map((t) => t.name),
    ...preview,
  });
}

async function overlay(tabId: number, state: OverlayState): Promise<boolean> {
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: ["/overlay.js"] });
    await browser.scripting.executeScript({
      target: { tabId },
      func: (s: OverlayState) => (globalThis as unknown as { __symbOverlay: (s: OverlayState) => void }).__symbOverlay(s),
      args: [state],
    });
    return true;
  } catch {
    return false;
  }
}

async function handleMessage(message: RuntimeMessage): Promise<RuntimeReply> {
  const settings = await getSettings();
  if (!settings) return { ok: false, error: "A extensão não está conectada ao symb" };
  try {
    switch (message.type) {
      case "symb:update": {
        // Acrescenta às tags que o item já tem (o destaque pode ter herdado alguma).
        const current = await apiRequest<{ tags: Tag[] }>(settings, `/api/items/${message.id}`);
        const tags = [...new Set([...current.tags.map((t) => t.name), ...message.tags])];
        await apiRequest(settings, `/api/items/${message.id}`, {
          method: "PATCH",
          body: { ...(message.note ? { note: message.note } : {}), tags },
        });
        return { ok: true };
      }
      case "symb:undo":
        for (const id of message.ids) {
          await apiRequest(settings, `/api/items/${id}`, { method: "DELETE" }).catch((err: unknown) => {
            if (!(err instanceof ApiError && err.status === 404)) throw err;
          });
        }
        return { ok: true };
      case "symb:open":
        await browser.tabs.create({ url: `${settings.appUrl}/items/${message.id}` });
        return { ok: true };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Mostra um sinal rápido no ícone da extensão, só naquela aba. */
async function flash(tabId: number, text: string, color: string) {
  await browser.action.setBadgeBackgroundColor({ tabId, color });
  await browser.action.setBadgeText({ tabId, text });
  setTimeout(() => void browser.action.setBadgeText({ tabId, text: "" }).catch(() => {}), 2500);
}
