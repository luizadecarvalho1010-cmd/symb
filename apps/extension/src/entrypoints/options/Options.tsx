import { useEffect, useState } from "react";
import { browser } from "wxt/browser";
import { apiRequest } from "@/lib/api";
import { flushQueue, getQueue, type QueuedRequest } from "@/lib/queue";
import { getSettings, isPreGranted, normalizeAppUrl, originPattern, saveSettings } from "@/lib/settings";

type Status = { kind: "idle" } | { kind: "testing" } | { kind: "ok"; message: string } | { kind: "error"; message: string };

export function Options() {
  const [appUrl, setAppUrl] = useState("");
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [queue, setQueue] = useState<QueuedRequest[]>([]);

  useEffect(() => {
    void getSettings().then((s) => {
      if (s) {
        setAppUrl(s.appUrl);
        setToken(s.token);
      }
    });
    void getQueue().then(setQueue);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let url: string;
    try {
      url = normalizeAppUrl(appUrl);
    } catch {
      return setStatus({ kind: "error", message: "Endereço inválido. Ex.: https://symb.vercel.app" });
    }
    if (!token.trim().startsWith("symb_")) {
      return setStatus({ kind: "error", message: "O token começa com symb_. Crie um em Configurações no app." });
    }
    setStatus({ kind: "testing" });

    // O domínio do app precisa de permissão (pedida uma vez, só para ele).
    if (!isPreGranted(url)) {
      const granted = await browser.permissions.request({ origins: [originPattern(url)] });
      if (!granted) {
        return setStatus({ kind: "error", message: "Sem essa permissão a extensão não consegue falar com o seu symb." });
      }
    }

    const settings = { appUrl: url, token: token.trim() };
    try {
      const me = await apiRequest<{ email: string | null; itemCount: number }>(settings, "/api/me");
      await saveSettings(settings);
      setAppUrl(url);
      setStatus({
        kind: "ok",
        message: `Conectado${me.email ? ` como ${me.email}` : ""} · ${me.itemCount.toLocaleString("pt-BR")} itens na biblioteca.`,
      });
      const { remaining } = await flushQueue();
      setQueue(remaining ? await getQueue() : []);
    } catch (err) {
      setStatus({ kind: "error", message: err instanceof Error ? err.message : "Não foi possível conectar" });
    }
  };

  return (
    <main style={{ maxWidth: 520, margin: "56px auto", padding: "0 24px", display: "grid", gap: 28 }}>
      <header style={{ display: "grid", gap: 6 }}>
        <h1 className="serif" style={{ margin: 0, fontWeight: 500, fontSize: 30 }}>
          Conectar ao symb
        </h1>
        <p className="muted" style={{ margin: 0 }}>
          Informe o endereço do seu app e um token pessoal. Para criar o token, abra o symb em{" "}
          <strong style={{ fontWeight: 500 }}>Configurações → Extensão do navegador</strong>.
        </p>
      </header>

      <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
        <label style={{ display: "grid", gap: 6 }}>
          <span className="label">Endereço do app</span>
          <input
            className="field"
            value={appUrl}
            onChange={(e) => setAppUrl(e.target.value)}
            placeholder="https://symb.vercel.app ou http://localhost:3000"
            required
          />
        </label>
        <label style={{ display: "grid", gap: 6 }}>
          <span className="label">Token pessoal</span>
          <input
            className="field"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="symb_…"
            autoComplete="off"
            required
          />
        </label>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button className="btn" disabled={status.kind === "testing"}>
            {status.kind === "testing" ? "Testando…" : "Salvar e testar"}
          </button>
          {status.kind === "ok" && (
            <span style={{ color: "var(--accent)" }} role="status">
              {status.message}
            </span>
          )}
          {status.kind === "error" && (
            <span className="error" role="alert">
              {status.message}
            </span>
          )}
        </div>
      </form>

      {queue.length > 0 && (
        <section style={{ display: "grid", gap: 8 }}>
          <span className="label">Aguardando envio ({queue.length})</span>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {queue.map((q) => (
              <li key={q.id}>
                {q.label} <span className="muted">· {q.lastError ?? "pendente"}</span>
              </li>
            ))}
          </ul>
          <div>
            <button
              className="btn"
              onClick={async () => {
                await flushQueue();
                setQueue(await getQueue());
              }}
            >
              Enviar agora
            </button>
          </div>
        </section>
      )}

      <section style={{ display: "grid", gap: 6 }} className="muted">
        <span className="label">Como usar</span>
        <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
          <li>Clique no ícone do symb (ou <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>) para salvar a página com nota, tags e coleções.</li>
          <li>Clique direito na página → <em>Salvar esta página no symb</em>, para salvar sem abrir nada.</li>
          <li>Clique direito num link → <em>Salvar link no symb</em>.</li>
          <li>
            Para mudar o atalho: <code>chrome://extensions/shortcuts</code>.
          </li>
        </ul>
      </section>
    </main>
  );
}
