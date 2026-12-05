// Copia o runtime WebAssembly do ONNX (usado pelo modelo de embeddings no navegador) para
// public/ort/<versão>/, para o app servir os arquivos em vez de depender de um CDN externo.
// Roda sozinho antes de `dev` e `build`.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
/** Sobe a partir do arquivo de entrada até achar o package.json do pacote. */
function packageRoot(entry, name) {
  let dir = path.dirname(entry);
  while (!existsSync(path.join(dir, "package.json")) || JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")).name !== name) {
    const up = path.dirname(dir);
    if (up === dir) throw new Error(`package.json de ${name} não encontrado`);
    dir = up;
  }
  return dir;
}
const transformers = packageRoot(require.resolve("@huggingface/transformers"), "@huggingface/transformers");
// A mesma versão do onnxruntime-web que o transformers.js usa.
const ort = packageRoot(createRequire(path.join(transformers, "package.json")).resolve("onnxruntime-web"), "onnxruntime-web");
const { version } = JSON.parse(readFileSync(path.join(ort, "package.json"), "utf8"));
const dist = path.join(ort, "dist");
const out = path.resolve(here, "../public/ort", version);

mkdirSync(out, { recursive: true });
for (const variant of ["ort-wasm-simd-threaded.asyncify", "ort-wasm-simd-threaded"]) {
  for (const ext of ["mjs", "wasm"]) {
    const file = `${variant}.${ext}`;
    if (!existsSync(path.join(out, file))) copyFileSync(path.join(dist, file), path.join(out, file));
  }
}
console.log(`onnxruntime-web ${version} → public/ort/${version}`);
