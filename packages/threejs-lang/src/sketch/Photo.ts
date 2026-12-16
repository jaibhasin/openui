/**
 * Photo: a tilted polaroid with a strip of tape and a hand-written caption, for a real-world
 * picture beside a diagram ("iPhone logic board teardown").
 *
 * Where it sits: an "html" component, in the page layout, below a Paper's drawing, or floated
 * in a Figure. `source` is either an image URL or a *search phrase*. The renderer never searches
 * the web itself: for a phrase it asks the host's `resolveImage(phrase) => Promise<url>`
 * (`ctx.resolveImage`, from createRenderer's options). Until an image has loaded — or with no
 * resolver, or when resolving or loading fails — the frame shows a sketched placeholder.
 *
 * ── Why debounce a streamed phrase ───────────────────────────────────────────────────────
 * While the model streams `Photo("iPhone logic board teardown")`, we see "iP", "iPhone lo",
 * "iPhone logic boa"… Resolving each would fire a burst of image searches for half-words and
 * show wrong pictures. So we wait until the phrase is final: the element is no longer partial
 * (its closing quote and parenthesis arrived), or the string has not changed for 300 ms.
 *
 * ── At most once per phrase ──────────────────────────────────────────────────────────────
 * Results are memoised per renderer: the first request for a phrase stores its promise, and
 * every later Photo (or re-render) with that phrase reuses it. And when a Photo's source changes
 * while a request is in flight, the older answer is ignored when it arrives (a "stale" result),
 * so a slow first search can't overwrite the picture for the current phrase.
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import type { PartRegistry, RenderContext } from "../reconciler/context";
import { readNumber, warnInvalid } from "../scene/parts/common";
import { SVG_NS } from "./Node";
import { roundedRectPoints, wobble } from "./wobble";

const photoProps = z.object({
  /** An image URL, or a search phrase the host resolves to one. */
  source: z.string(),
  caption: z.string().optional(),
  /** Rotation in degrees (default 0). */
  tilt: z.number().optional(),
});
type PhotoProps = z.infer<typeof photoProps>;

/** How long a streamed phrase must stay the same before we resolve it. */
export const PHOTO_DEBOUNCE_MS = 300;

/** What the frame shows. */
export type PhotoState = "placeholder" | "loading" | "loaded" | "failed";

interface PhotoInstance {
  el: HTMLElement;
  img: HTMLImageElement;
  placeholder: SVGSVGElement;
  captionEl: HTMLElement;
  ctx: RenderContext;
  /** The current source string. */
  source: string;
  /** Bumped on every source change: answers for an older token are stale. */
  token: number;
  timer: ReturnType<typeof setTimeout> | null;
  disposed: boolean;
}

/**
 * The memo of resolver promises, one map per renderer. Keyed by the part registry, which each
 * renderer creates once (the view may be replaced between responses).
 */
const memo = new WeakMap<PartRegistry, Map<string, Promise<string>>>();

function resolveOnce(ctx: RenderContext, phrase: string): Promise<string> {
  let map = memo.get(ctx.parts);
  if (!map) memo.set(ctx.parts, (map = new Map()));
  let promise = map.get(phrase);
  if (!promise) {
    // Wrap so a resolver that throws synchronously becomes a rejected promise.
    promise = new Promise<string>((resolve) => resolve(ctx.resolveImage!(phrase)));
    map.set(phrase, promise);
  }
  return promise;
}

/** Sources used as they are. */
export const isUrl = (s: string) => /^(https?:|data:)/i.test(s.trim());

const photo: ThreeComponent<PhotoProps, PhotoInstance> = {
  kind: "html",
  create(ctx) {
    const el = document.createElement("figure");
    el.className = "oui3-photo";
    const tape = document.createElement("span");
    tape.className = "oui3-photo-tape";
    const frame = document.createElement("div");
    frame.className = "oui3-photo-frame";
    const img = document.createElement("img");
    img.className = "oui3-photo-img";
    img.alt = "";
    img.hidden = true;
    const placeholder = makePlaceholder(ctx.element?.componentId ?? "photo");
    frame.append(placeholder, img);
    const captionEl = document.createElement("figcaption");
    captionEl.className = "oui3-photo-caption";
    el.append(tape, frame, captionEl);

    const inst: PhotoInstance = {
      el,
      img,
      placeholder,
      captionEl,
      ctx,
      source: "",
      token: 0,
      timer: null,
      disposed: false,
    };
    img.addEventListener("load", () => {
      if (img.dataset.src === img.getAttribute("src")) show(inst, "loaded");
    });
    img.addEventListener("error", () => {
      if (img.dataset.src === img.getAttribute("src")) show(inst, "failed");
    });
    show(inst, "placeholder");
    return inst;
  },

  update(inst, props, ctx) {
    const caption = typeof props.caption === "string" ? props.caption : "";
    inst.captionEl.textContent = caption;
    inst.captionEl.hidden = !caption;
    inst.img.alt = caption;
    const tilt = readNumber(props.tilt, 0, -180, 180);
    if (tilt.invalid) warnInvalid(ctx, "Photo", "tilt");
    inst.el.style.transform = tilt.value ? `rotate(${tilt.value}deg)` : "";

    const source = typeof props.source === "string" ? props.source.trim() : "";
    // The node is partial while its line is still streaming (fall back to the whole stream).
    const partial = ctx.element?.partial ?? ctx.view.isStreaming;
    if (source === inst.source) {
      // Same phrase, now final: resolve without waiting for the debounce.
      if (inst.timer && !partial) {
        clearTimer(inst);
        resolve(inst, source);
      }
      return;
    }
    inst.source = source;
    inst.token++;
    clearTimer(inst);
    if (!source) return show(inst, "placeholder");
    if (isUrl(source)) return load(inst, source);
    if (!ctx.resolveImage) return show(inst, "placeholder");
    show(inst, "placeholder");
    if (partial) {
      inst.timer = setTimeout(() => {
        inst.timer = null;
        resolve(inst, source);
      }, PHOTO_DEBOUNCE_MS);
    } else {
      resolve(inst, source);
    }
  },

  dispose(inst) {
    inst.disposed = true;
    inst.token++;
    clearTimer(inst);
  },

  node: (inst) => inst.el,
};

function clearTimer(inst: PhotoInstance) {
  if (inst.timer) clearTimeout(inst.timer);
  inst.timer = null;
}

/** Ask the resolver (memoised) for `phrase`, ignoring the answer if the source moved on. */
function resolve(inst: PhotoInstance, phrase: string) {
  const token = inst.token;
  const current = () => !inst.disposed && inst.token === token;
  resolveOnce(inst.ctx, phrase).then(
    (url) => {
      if (!current()) return;
      if (typeof url === "string" && url) load(inst, url);
      else show(inst, "failed");
    },
    () => {
      if (current()) show(inst, "failed");
    },
  );
}

/** Start loading an image URL; the placeholder stays until the image's load event. */
function load(inst: PhotoInstance, url: string) {
  inst.img.dataset.src = url;
  inst.img.setAttribute("src", url);
  // An already-cached image may be complete at once.
  if (inst.img.complete && inst.img.naturalWidth > 0) show(inst, "loaded");
  else show(inst, "loading");
}

function show(inst: PhotoInstance, state: PhotoState) {
  inst.el.dataset.state = state;
  const loaded = state === "loaded";
  inst.img.hidden = !loaded;
  inst.placeholder.style.display = loaded ? "none" : "";
  if (state === "placeholder" || state === "failed") {
    inst.img.removeAttribute("src");
    delete inst.img.dataset.src;
  }
  inst.ctx.loop.invalidate();
}

/** A sketched picture placeholder: a wobbly frame with a hill and a sun, in a 100×75 viewBox. */
function makePlaceholder(seed: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "oui3-photo-placeholder");
  svg.setAttribute("viewBox", "0 0 100 75");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const frame = document.createElementNS(SVG_NS, "path");
  frame.setAttribute("d", wobble(roundedRectPoints(4, 4, 92, 67, 4), seed));
  const hill = document.createElementNS(SVG_NS, "path");
  hill.setAttribute(
    "d",
    wobble(
      [
        [10, 62],
        [34, 38],
        [50, 52],
        [64, 42],
        [90, 62],
      ],
      `${seed}:hill`,
    ),
  );
  const sun = document.createElementNS(SVG_NS, "circle");
  sun.setAttribute("cx", "74");
  sun.setAttribute("cy", "22");
  sun.setAttribute("r", "7");
  svg.append(frame, hill, sun);
  return svg;
}

export const Photo = defineComponent({
  name: "Photo",
  props: photoProps,
  description:
    'A tilted polaroid photo: Photo("what it shows, as an image search phrase, or a URL", "caption", tilt = 0 degrees).',
  component: photo,
});
