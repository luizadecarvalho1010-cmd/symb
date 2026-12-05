import { browser } from "wxt/browser";
import { ApiError } from "@/lib/api";
import { flushQueue } from "@/lib/queue";
import { extractFromTab, fallbackPage, saveLink } from "@/lib/save";
import { getSettings } from "@/lib/settings";

const MENU_SAVE_PAGE = "symb-save-page";
const MENU_SAVE_LINK = "symb-save-link";
const ALARM_FLUSH = "symb-flush-queue";

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    await browser.contextMenus.removeAll();
    browser.contextMenus.create({ id: MENU_SAVE_PAGE, title: "Salvar esta página no symb", contexts: ["page"] });
    browser.contextMenus.create({ id: MENU_SAVE_LINK, title: "Salvar link no symb", contexts: ["link"] });
    await browser.alarms.create(ALARM_FLUSH, { periodInMinutes: 1 });
    if (reason === "install" && !(await getSettings())) await browser.runtime.openOptionsPage();
  });

  browser.runtime.onStartup.addListener(() => void flushQueue());
  browser.alarms.onAlarm.addListener((alarm) => alarm.name === ALARM_FLUSH && void flushQueue());

  browser.contextMenus.onClicked.addListener(async (info, tab) => {
    const settings = await getSettings();
    if (!settings) return browser.runtime.openOptionsPage();
    const tabId = tab?.id;
    try {
      if (info.menuItemId === MENU_SAVE_PAGE && tabId !== undefined) {
        const page = (await extractFromTab(tabId)) ?? fallbackPage(tab ?? {});
        if (!page) throw new Error("Esta página não pode ser salva");
        const result = await saveLink(settings, page);
        await flash(tabId, result.status === "queued" ? "…" : "✓", "#4f6b55");
      } else if (info.menuItemId === MENU_SAVE_LINK && info.linkUrl) {
        const page = fallbackPage({ url: info.linkUrl, title: info.selectionText });
        if (!page) throw new Error("Link inválido");
        const result = await saveLink(settings, page);
        if (tabId !== undefined) await flash(tabId, result.status === "queued" ? "…" : "✓", "#4f6b55");
      }
    } catch (err) {
      console.error("symb:", err instanceof ApiError ? err.message : err);
      if (tabId !== undefined) await flash(tabId, "!", "#a4493d");
    }
  });
});

/** Mostra um sinal rápido no ícone da extensão, só naquela aba. */
async function flash(tabId: number, text: string, color: string) {
  await browser.action.setBadgeBackgroundColor({ tabId, color });
  await browser.action.setBadgeText({ tabId, text });
  setTimeout(() => void browser.action.setBadgeText({ tabId, text: "" }).catch(() => {}), 2500);
}
