/// <reference lib="webworker" />
import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";
import type { WorkerRequest, WorkerResponse } from "./protocol";

/**
 * Roda o modelo de embeddings fora da thread da página (a interface não trava).
 * O modelo (~120 MB) vem do Hugging Face na primeira vez e fica no cache do navegador;
 * o runtime WebAssembly é servido pelo próprio app (public/ort).
 */

const post = (msg: WorkerResponse) => (self as unknown as Worker).postMessage(msg);

const onnx = env.backends.onnx;
if (onnx.wasm) {
  const base = `/ort/${onnx.versions?.web}/`;
  // Mesmo critério do transformers.js: Safari antigo sem WebGPU não roda a versão "asyncify".
  const ua = self.navigator.userAgent;
  const oldSafari = /^((?!chrome|android).)*safari/i.test(ua) && !("gpu" in self.navigator);
  const variant = oldSafari ? "ort-wasm-simd-threaded" : "ort-wasm-simd-threaded.asyncify";
  onnx.wasm.wasmPaths = { mjs: `${base}${variant}.mjs`, wasm: `${base}${variant}.wasm` };
}
env.allowLocalModels = false;

let extractor: Promise<FeatureExtractionPipeline> | null = null;
let loadedModel = "";

function load(model: string) {
  if (extractor && loadedModel === model) return extractor;
  loadedModel = model;
  const files = new Map<string, { loaded: number; total: number }>();
  extractor = pipeline("feature-extraction", model, {
    dtype: "q8",
    device: "wasm",
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== "progress" || !p.file) return;
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
      let loaded = 0;
      let total = 0;
      for (const f of files.values()) {
        loaded += f.loaded;
        total += f.total;
      }
      post({ type: "progress", loaded, total });
    },
  }) as Promise<FeatureExtractionPipeline>;
  extractor.then(
    () => post({ type: "ready", device: "wasm" }),
    () => {
      extractor = null; // permite tentar de novo
    },
  );
  return extractor;
}

// Um pedido de cada vez: o modelo não ganha nada rodando dois em paralelo.
let queue = Promise.resolve();

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (req.type !== "embed") return;
  queue = queue.then(async () => {
    try {
      // Permite apontar para uma cópia própria do modelo (ex.: em testes ou sem acesso ao Hugging Face).
      if (req.modelHost) env.remoteHost = req.modelHost;
      const run = await load(req.model);
      // O e5 foi treinado com estes prefixos: "query:" para buscas, "passage:" para documentos.
      const inputs = req.texts.map((t) => `${req.kind}: ${t}`);
      const output = await run(inputs, { pooling: "mean", normalize: true });
      post({ type: "result", id: req.id, vectors: output.tolist() as number[][] });
    } catch (err) {
      post({ type: "error", id: req.id, message: err instanceof Error ? err.message : String(err) });
    }
  });
};
