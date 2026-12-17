/**
 * The live-model proxy: POST /api/generate { prompt, history? } streams the model's openui-lang
 * back as text/plain chunks. The browser never sees the API key; it stays in this process.
 *
 *   ANTHROPIC_API_KEY   the key (or an `ant auth login` profile; see the README)
 *   THREEJS_MODEL       the model (default claude-opus-5-5)
 *   THREEJS_EFFORT      low | medium | high (default medium)
 *   PORT                default 8787 (vite proxies /api here in dev)
 *
 * The system prompt is the library's own: threeLibrary.prompt(promptOptions), so the model is
 * taught exactly the components the renderer has.
 *
 * Run: pnpm --filter threejs-showcase proxy   (builds the package, then starts this file)
 */
import Anthropic from "@anthropic-ai/sdk";
import { promptOptions, threeLibrary } from "@openuidev/threejs-lang";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const MODEL = process.env.THREEJS_MODEL || "claude-opus-5-5";
const EFFORT = (process.env.THREEJS_EFFORT || "medium") as "low" | "medium" | "high";
const PORT = Number(process.env.PORT) || 8787;

const SYSTEM = threeLibrary.prompt(promptOptions);
const client = new Anthropic();

interface GenerateRequest {
  prompt: string;
  /** Earlier turns: the user's prompts and the model's programs, oldest first. */
  history?: { role: "user" | "assistant"; content: string }[];
}

async function readJson(req: IncomingMessage): Promise<GenerateRequest> {
  let body = "";
  for await (const chunk of req) body += chunk;
  const parsed = JSON.parse(body) as GenerateRequest;
  if (typeof parsed.prompt !== "string" || !parsed.prompt.trim())
    throw new Error("prompt is required");
  return parsed;
}

async function generate(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let input: GenerateRequest;
  try {
    input = await readJson(req);
  } catch (error) {
    res.writeHead(400, { "content-type": "text/plain" }).end(String(error));
    return;
  }
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...(input.history ?? []).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: input.prompt },
  ];

  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    output_config: { effort: EFFORT },
    // If a safety classifier declines, the API re-runs the request on its recommended fallback
    // model instead of returning an empty refusal.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages,
  });
  // Stop generating (and billing) if the browser goes away mid-stream.
  res.on("close", () => {
    if (!res.writableFinished) stream.abort();
  });

  res.writeHead(200, {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
    "x-model": MODEL,
  });
  // Send the headers now. Node otherwise holds them until the first res.write(), and the model
  // thinks silently before its first word (two minutes is normal for Fable at effort high), so
  // the page would have no sign the request even arrived. With the headers out, the page knows
  // it was accepted and can show "thinking" with a timer until the program starts to stream.
  res.flushHeaders();
  const started = Date.now();
  const seconds = () => ((Date.now() - started) / 1000).toFixed(0);
  console.log(`[proxy] asked: ${JSON.stringify(input.prompt.slice(0, 80))}, thinking…`);
  try {
    let wroteText = false;
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        if (!wroteText) console.log(`[proxy] first text after ${seconds()}s`);
        wroteText = true;
        res.write(event.delta.text);
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal") res.write("\n// the model declined this request\n");
    console.log(
      `[proxy] ${final.model} ${final.stop_reason} in ${seconds()}s in=${final.usage.input_tokens}` +
        ` cached=${final.usage.cache_read_input_tokens ?? 0} out=${final.usage.output_tokens}`,
    );
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      console.error("[proxy] no valid credentials: set ANTHROPIC_API_KEY or run `ant auth login`");
    } else if (error instanceof Anthropic.RateLimitError) {
      console.error("[proxy] rate limited; try again shortly");
    } else if (error instanceof Anthropic.APIError) {
      console.error(`[proxy] API error ${error.status}: ${error.message}`);
    } else if (!(error instanceof Anthropic.APIUserAbortError)) {
      console.error("[proxy] failed", error);
    }
  } finally {
    res.end();
  }
}

createServer((req, res) => {
  if (req.method === "POST" && req.url === "/api/generate") {
    void generate(req, res);
  } else if (req.method === "GET" && req.url === "/api/health") {
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ model: MODEL }));
  } else {
    res.writeHead(404).end();
  }
}).listen(PORT, () => console.log(`[proxy] ${MODEL} on http://localhost:${PORT}`));
