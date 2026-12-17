/**
 * The live-model proxy: POST /api/generate { prompt, history? } streams the model's openui-lang
 * back as text/plain chunks. The browser never sees the API key; it stays in this process.
 *
 *   ANTHROPIC_API_KEY   the key (or an `ant auth login` profile; see the README)
 *   THREEJS_MODEL       fallback when the page does not send a known model (default claude-sonnet-5-5)
 *   OPENAI_API_KEY      required for GPT Sol, Luna, and Astra
 *   THREEJS_EFFORT      low | medium | high (default low — first text arrives sooner)
 *   PORT                default 8787 (vite proxies /api here in dev)
 *
 * The system prompt is the scene prompt: scenePromptLibrary.prompt(promptOptions). That teaches
 * the Figure, the shapes, and a short control set. The renderer is still the full threeLibrary,
 * so a table or a form in a reply still draws. Spec-coverage recordings use
 * threeLibrary.prompt(fullPromptOptions) instead.
 *
 * Every finished reply is saved twice: recordings/live/ (a backup) and public/saved/ (the
 * showcase Scene list). The page reads public/saved/index.json, so a new render appears in the
 * menu without a reload.
 *
 * Run: pnpm --filter threejs-showcase proxy   (builds the package, then starts this file)
 */
import Anthropic from "@anthropic-ai/sdk";
import { promptOptions, scenePromptLibrary } from "@openuidev/threejs-lang";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { sceneModel, type SceneModelId } from "../src/models.ts";

const MODEL = process.env.THREEJS_MODEL || "claude-sonnet-5-5";
const EFFORT = (process.env.THREEJS_EFFORT || "low") as "low" | "medium" | "high";
const PORT = Number(process.env.PORT) || 8787;

const SYSTEM = scenePromptLibrary.prompt(promptOptions);
/** Backup copies. Trailing slash: file names resolve inside the directory. */
const SAVE_DIR = new URL("../recordings/live/", import.meta.url);
/** What the showcase Scene menu loads. Served by Vite from public/ at /saved/. */
const SHOWCASE_DIR = new URL("../public/saved/", import.meta.url);
const client = new Anthropic();

interface GenerateRequest {
  prompt: string;
  /** Earlier turns: the user's prompts and the model's programs, oldest first. */
  history?: { role: "user" | "assistant"; content: string }[];
  /** A model from the showcase menu. Anything else falls back to THREEJS_MODEL. */
  model?: string;
}

function chosenModel(requested: string | undefined): SceneModelId {
  const fromRequest = requested ? sceneModel(requested) : undefined;
  if (fromRequest) return fromRequest.id;
  const fromEnv = sceneModel(MODEL);
  return fromEnv?.id ?? "claude-sonnet-5-5";
}

/** One streamed piece of the reply and when it arrived (ms), as replay.ts expects. */
interface Chunk {
  t: number;
  text: string;
}

/** A file name for this reply: date, time, and a slug of the prompt. No path characters. */
function recordingName(input: GenerateRequest): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const slug =
    input.prompt
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50) || "reply";
  return `${stamp}-${slug}`;
}

/**
 * Save a finished reply so a paid answer is never lost, in the recording format the page replays:
 *
 *   public/saved/2026-12-17-153012-how-a-jet-engine-works.json
 *   { title, prompt, model, chunks: [{ t, text }, …] }
 *
 * The same file is copied to recordings/live/. public/saved/index.json is the Scene menu's list.
 * Times start at the first text, not at the request, so a replay doesn't sit through the model's
 * silent thinking first. A follow-up is saved too, marked in its title.
 *
 * Returns the file name (no extension), or null if saving failed.
 */
function saveReply(name: string, input: GenerateRequest, model: string, chunks: Chunk[]): string | null {
  try {
    const first = chunks[0]!.t;
    const followUp = input.history?.length ? " (follow-up)" : "";
    const recording = {
      title: `${input.prompt.slice(0, 60)}${followUp}`,
      prompt: input.prompt,
      model,
      chunks: chunks.map((c) => ({ t: c.t - first, text: c.text })),
    };
    const body = JSON.stringify(recording, null, 1) + "\n";
    mkdirSync(SAVE_DIR, { recursive: true });
    mkdirSync(SHOWCASE_DIR, { recursive: true });
    writeFileSync(new URL(`${name}.json`, SAVE_DIR), body);
    writeFileSync(new URL(`${name}.json`, SHOWCASE_DIR), body);
    const indexUrl = new URL("index.json", SHOWCASE_DIR);
    let names: string[] = [];
    try {
      names = JSON.parse(readFileSync(indexUrl, "utf8")) as string[];
      if (!Array.isArray(names)) names = [];
    } catch {
      names = [];
    }
    if (!names.includes(name)) names.push(name);
    writeFileSync(indexUrl, JSON.stringify(names, null, 1) + "\n");
    console.info(`[proxy] saved ${fileURLToPath(new URL(`${name}.json`, SHOWCASE_DIR))}`);
    return name;
  } catch (error) {
    // Saving is a convenience; never let it break the reply the page already has.
    console.error("[proxy] could not save the reply", error);
    return null;
  }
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
  const model = chosenModel(input.model);
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...(input.history ?? []).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: input.prompt },
  ];

  if (sceneModel(model)?.vendor === "openai") {
    await generateOpenAI(input, model, messages, res);
    return;
  }

  const stream = client.beta.messages.stream({
    model,
    // A scene is a few dozen statements. 16k stops a runaway reply without clipping a real one.
    max_tokens: 16000,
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

  const savedName = recordingName(input);
  res.writeHead(200, {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
    "x-model": model,
    "x-recording": savedName,
  });
  // Send the headers now. Node otherwise holds them until the first res.write(), and the model
  // thinks silently before its first word (two minutes is normal for Fable at effort high), so
  // the page would have no sign the request even arrived. With the headers out, the page knows
  // it was accepted and can show "thinking" with a timer until the program starts to stream.
  res.flushHeaders();
  const started = Date.now();
  const seconds = () => ((Date.now() - started) / 1000).toFixed(0);
  console.info(`[proxy] asked: ${JSON.stringify(input.prompt.slice(0, 80))}, thinking…`);
  try {
    // Every text delta, with when it arrived, so the finished reply can be saved for replay.
    const chunks: Chunk[] = [];
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        if (!chunks.length) console.info(`[proxy] first text after ${seconds()}s`);
        chunks.push({ t: Date.now() - started, text: event.delta.text });
        res.write(event.delta.text);
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal") res.write("\n// the model declined this request\n");
    console.info(
      `[proxy] ${final.model} ${final.stop_reason} in ${seconds()}s in=${final.usage.input_tokens}` +
        ` cached=${final.usage.cache_read_input_tokens ?? 0} out=${final.usage.output_tokens}`,
    );
    if (chunks.length) saveReply(savedName, input, final.model, chunks);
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

/**
 * Stream an OpenAI chat completion. GPT Sol, Luna, and Astra are not Claude models, so they
 * cannot go through the Anthropic SDK. Needs OPENAI_API_KEY.
 */
async function generateOpenAI(
  input: GenerateRequest,
  model: SceneModelId,
  messages: Anthropic.Beta.BetaMessageParam[],
  res: ServerResponse,
): Promise<void> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    res
      .writeHead(400, { "content-type": "text/plain" })
      .end("OPENAI_API_KEY is not set. Sonnet, Opus, and Fable use ANTHROPIC_API_KEY.");
    return;
  }
  const ac = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) ac.abort();
  });
  let upstream: Response;
  try {
    upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        stream: true,
        max_completion_tokens: 16000,
        messages: [
        { role: "system", content: SYSTEM },
        ...messages.map((message) => ({
          role: message.role,
          content: typeof message.content === "string" ? message.content : "",
        })),
      ],
      }),
      signal: ac.signal,
    });
  } catch (error) {
    if (ac.signal.aborted) return;
    res.writeHead(502, { "content-type": "text/plain" }).end(String(error));
    return;
  }
  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "");
    res
      .writeHead(upstream.status || 502, { "content-type": "text/plain" })
      .end(detail.slice(0, 500) || `OpenAI answered ${upstream.status}`);
    return;
  }

  const savedName = recordingName(input);
  res.writeHead(200, {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
    "x-model": model,
    "x-recording": savedName,
  });
  res.flushHeaders();
  const started = Date.now();
  const seconds = () => ((Date.now() - started) / 1000).toFixed(0);
  console.info(`[proxy] asked ${model}: ${JSON.stringify(input.prompt.slice(0, 80))}, thinking…`);
  const chunks: Chunk[] = [];
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let text = "";
        try {
          const json = JSON.parse(data) as { choices?: { delta?: { content?: string } }[] };
          text = json.choices?.[0]?.delta?.content ?? "";
        } catch {
          continue;
        }
        if (!text) continue;
        if (!chunks.length) console.info(`[proxy] first text after ${seconds()}s`);
        chunks.push({ t: Date.now() - started, text });
        res.write(text);
      }
    }
    console.info(`[proxy] ${model} done in ${seconds()}s`);
    if (chunks.length) saveReply(savedName, input, model, chunks);
  } catch (error) {
    if (ac.signal.aborted) return;
    console.error("[proxy] OpenAI stream failed", error);
  } finally {
    res.end();
  }
}

/** Names in public/saved/index.json. Missing or unreadable means none yet. */
function savedNames(): string[] {
  try {
    const names = JSON.parse(readFileSync(new URL("index.json", SHOWCASE_DIR), "utf8")) as unknown;
    return Array.isArray(names) ? names.filter((name) => typeof name === "string") : [];
  } catch {
    return [];
  }
}

/**
 * One saved recording. The name is the file name without `.json`, and it may only be
 * letters, numbers, dots, and hyphens so a request cannot read outside public/saved/.
 */
function savedFile(name: string): string | null {
  if (!/^[\w.-]+$/.test(name)) return null;
  const file = new URL(`${name}.json`, SHOWCASE_DIR);
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

createServer((req, res) => {
  const url = req.url ?? "";
  if (req.method === "POST" && url === "/api/generate") {
    void generate(req, res);
  } else if (req.method === "GET" && url === "/api/health") {
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ model: MODEL }));
  } else if (req.method === "GET" && url === "/api/recordings") {
    // The page loads this into the Scene menu. Vite serves /saved/*.json as the app HTML,
    // so the list has to come from here.
    res
      .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
      .end(JSON.stringify(savedNames()));
  } else if (req.method === "GET" && url.startsWith("/api/recordings/")) {
    const name = decodeURIComponent(url.slice("/api/recordings/".length)).replace(/\.json$/, "");
    const body = savedFile(name);
    if (body === null) {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(body);
  } else {
    res.writeHead(404).end();
  }
}).listen(PORT, () => console.info(`[proxy] ${MODEL} on http://localhost:${PORT}`));
