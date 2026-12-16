// Tests for Photo: URL sources, the memoised resolver, debouncing a streamed phrase, failures
// and stale results.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { Photo } from "../sketch/Photo";
import { mount, type Harness } from "./helpers";

const lib = createLibrary({ components: [Photo], root: "Photo" });
let h: Harness;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  h?.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const photo = () => h.container.querySelector<HTMLElement>(".oui3-photo")!;
const img = () => photo().querySelector<HTMLImageElement>("img")!;
const placeholderShown = () =>
  photo().querySelector<SVGElement>(".oui3-photo-placeholder")!.style.display !== "none";

/** A resolver whose promises the test settles by hand. */
function deferredResolver() {
  const calls: { phrase: string; resolve(url: string): void; reject(e: unknown): void }[] = [];
  const fn = vi.fn(
    (phrase: string) =>
      new Promise<string>((resolve, reject) => calls.push({ phrase, resolve, reject })),
  );
  return { fn, calls };
}

describe("Photo", () => {
  it("uses URL sources directly, never calling the resolver", () => {
    const resolveImage = vi.fn(async () => "x");
    h = mount(lib, { resolveImage });
    h.update('root = Photo("https://example.com/board.jpg", "logic board", -4)');
    expect(img().getAttribute("src")).toBe("https://example.com/board.jpg");
    h.update('root = Photo("data:image/png;base64,AAAA", "inline")');
    expect(img().getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(resolveImage).not.toHaveBeenCalled();
    expect(photo().querySelector("figcaption")!.textContent).toBe("inline");
  });

  it("rotates by tilt and shows a placeholder with the caption without a resolver", () => {
    h = mount(lib);
    h.update('root = Photo("iPhone logic board teardown", "the board", -4)');
    expect(photo().style.transform).toBe("rotate(-4deg)");
    expect(photo().querySelector(".oui3-photo-tape")).not.toBeNull();
    expect(placeholderShown()).toBe(true);
    expect(img().hasAttribute("src")).toBe(false);
    expect(photo().querySelector("figcaption")!.textContent).toBe("the board");
  });

  it("calls the resolver once for a phrase, even across 5 re-renders", async () => {
    const resolveImage = vi.fn(async (phrase: string) => `https://img/${phrase.length}.jpg`);
    h = mount(lib, { resolveImage });
    for (let i = 0; i < 5; i++) {
      h.update(`root = Photo("iPhone logic board", "caption ${i}", ${i})`);
      await h.settle();
    }
    expect(resolveImage).toHaveBeenCalledTimes(1);
    expect(resolveImage).toHaveBeenCalledWith("iPhone logic board");
    expect(img().getAttribute("src")).toBe("https://img/18.jpg");
    // The image shows once it has loaded.
    img().dispatchEvent(new Event("load"));
    expect(photo().dataset.state).toBe("loaded");
    expect(placeholderShown()).toBe(false);
  });

  it("resolves only the final phrase of a growing, partial node", async () => {
    const resolveImage = vi.fn(async () => "https://img/final.jpg");
    h = mount(lib, { resolveImage });
    const full = 'root = Photo("iPhone logic board teardown", "board")';
    // The phrase streams in a few characters at a time, faster than the debounce.
    for (let n = 'root = Photo("iP'.length; n < full.length - 12; n += 4) {
      h.update(full.slice(0, n), true);
      vi.advanceTimersByTime(100);
    }
    expect(resolveImage).not.toHaveBeenCalled();
    h.update(full, false);
    await h.settle();
    expect(resolveImage).toHaveBeenCalledTimes(1);
    expect(resolveImage).toHaveBeenCalledWith("iPhone logic board teardown");
  });

  it("resolves a phrase that stops changing for 300 ms while still streaming", async () => {
    const resolveImage = vi.fn(async () => "https://img/x.jpg");
    h = mount(lib, { resolveImage });
    h.update('root = Photo("iPhone logic', true);
    vi.advanceTimersByTime(299);
    expect(resolveImage).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(resolveImage).toHaveBeenCalledWith("iPhone logic");
  });

  it("shows the placeholder when the resolver rejects", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const resolveImage = vi.fn(async () => {
      throw new Error("no results");
    });
    h = mount(lib, { resolveImage });
    h.update('root = Photo("a very obscure thing", "obscure")');
    await h.settle();
    expect(resolveImage).toHaveBeenCalledTimes(1);
    expect(photo().dataset.state).toBe("failed");
    expect(placeholderShown()).toBe(true);
    expect(img().hasAttribute("src")).toBe(false);
  });

  it("ignores a stale result when the source changed while loading", async () => {
    const { fn, calls } = deferredResolver();
    h = mount(lib, { resolveImage: fn });
    h.update('root = Photo("first phrase")');
    h.update('root = Photo("second phrase")');
    expect(calls.map((c) => c.phrase)).toEqual(["first phrase", "second phrase"]);
    calls[1]!.resolve("https://img/second.jpg");
    await h.settle();
    calls[0]!.resolve("https://img/first.jpg");
    await h.settle();
    expect(img().getAttribute("src")).toBe("https://img/second.jpg");
  });
});
