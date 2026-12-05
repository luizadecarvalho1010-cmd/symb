import { browser } from "wxt/browser";

export interface Settings {
  /** Endereço do app, ex.: https://symb.vercel.app (sem barra no fim). */
  appUrl: string;
  token: string;
}

// storage.local (não sync): o token não deve viajar para outros navegadores.
const KEY = "settings";

export async function getSettings(): Promise<Settings | null> {
  const data = await browser.storage.local.get(KEY);
  const s = data[KEY] as Settings | undefined;
  return s?.appUrl && s?.token ? s : null;
}

export async function saveSettings(settings: Settings): Promise<void> {
  await browser.storage.local.set({ [KEY]: { ...settings, appUrl: normalizeAppUrl(settings.appUrl) } });
}

export function normalizeAppUrl(input: string): string {
  const url = new URL(input.trim());
  return url.origin;
}

/** Padrão de permissão para o domínio do app (localhost já vem liberado no manifest). */
export function originPattern(appUrl: string): string {
  const { protocol, hostname } = new URL(appUrl);
  return `${protocol}//${hostname}/*`;
}

export function isPreGranted(appUrl: string): boolean {
  const { hostname } = new URL(appUrl);
  return hostname === "localhost" || hostname === "127.0.0.1";
}
