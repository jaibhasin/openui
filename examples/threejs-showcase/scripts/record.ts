/**
 * Record a live model response for replay:
 *
 *   pnpm --filter threejs-showcase record <name> "<prompt>" ["<title>"]
 *
 * Calls the running proxy (pnpm proxy), timestamps every chunk as it arrives, and writes
 * recordings/<name>.json in the format replay.ts reads.
 */
import { writeFileSync } from "node:fs";

const [name, prompt, title] = process.argv.slice(2);
if (!name || !prompt) {
  console.error('usage: record <name> "<prompt>" ["<title>"]');
  process.exit(1);
}
const endpoint = process.env.PROXY_URL || "http://localhost:8787/api/generate";

const started = Date.now();
const res = await fetch(endpoint, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ prompt }),
});
if (!res.ok || !res.body) {
  console.error(`proxy answered ${res.status}: ${await res.text()}`);
  process.exit(1);
}
const decoder = new TextDecoder();
const chunks: { t: number; text: string }[] = [];
const reader = res.body.getReader();
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  const text = decoder.decode(value, { stream: true });
  if (text) chunks.push({ t: Date.now() - started, text });
}
const model = res.headers.get("x-model") ?? "unknown";
const out = new URL(`../recordings/${name}.json`, import.meta.url);
writeFileSync(out, JSON.stringify({ title: title || name, prompt, model, chunks }, null, 1) + "\n");
const total = chunks.map((c) => c.text).join("");
console.log(`wrote ${out.pathname}: ${chunks.length} chunks, ${total.length} chars, ${model}`);
