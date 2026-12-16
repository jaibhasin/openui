/**
 * Tests for the shared page renderer (gpu/sharedRenderer.ts) using the noop GPU backend.
 *
 * jsdom has no WebGL, no layout and no IntersectionObserver/ResizeObserver, so: the backend only
 * counts calls, getBoundingClientRect is stubbed per element, and requestAnimationFrame is a
 * fake queue we flush by hand.
 */
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNoopBackend } from "../gpu/backend";
import {
  __resetSharedRendererForTests,
  acquireSharedRenderer,
  type ViewportEntry,
} from "../gpu/sharedRenderer";

let queue: FrameRequestCallback[] = [];
const raf = (cb: FrameRequestCallback) => (queue.push(cb), queue.length);
const flush = () => {
  const q = queue;
  queue = [];
  for (const cb of q) cb(0);
};

function stubRect(el: HTMLElement, x: number, y: number, width: number, height: number) {
  el.getBoundingClientRect = () =>
    ({
      x,
      y,
      width,
      height,
      top: y,
      left: x,
      right: x + width,
      bottom: y + height,
      toJSON() {},
    }) as DOMRect;
}

function makeEntry(parent: HTMLElement = document.body, rect = [0, 0, 100, 100]): ViewportEntry {
  const element = document.createElement("div");
  parent.appendChild(element);
  const [x, y, w, h] = rect;
  stubRect(element, x!, y!, w!, h!);
  return {
    element,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    visible: true,
  };
}

beforeEach(() => {
  queue = [];
  __resetSharedRendererForTests();
  document.body.innerHTML = "";
});

afterEach(() => {
  __resetSharedRendererForTests();
});

describe("acquireSharedRenderer", () => {
  it("returns the same instance for two acquires", () => {
    const gpu = createNoopBackend();
    const a = acquireSharedRenderer(gpu, raf);
    const b = acquireSharedRenderer(createNoopBackend(), raf);
    expect(a).toBe(b);
    expect(a.canvas).toBe(gpu.canvas);
    expect(gpu.canvas.parentElement).toBe(document.body);
  });

  it("disposes the backend only after both release", () => {
    const gpu = createNoopBackend();
    const a = acquireSharedRenderer(gpu, raf);
    const b = acquireSharedRenderer(gpu, raf);
    a.release();
    expect(gpu.calls.dispose).toBe(0);
    b.release();
    expect(gpu.calls.dispose).toBe(1);
    expect(gpu.canvas.parentElement).toBeNull();
    // A later acquire builds a fresh renderer.
    const gpu2 = createNoopBackend();
    const c = acquireSharedRenderer(gpu2, raf);
    expect(c).not.toBe(a);
    expect(c.canvas).toBe(gpu2.canvas);
  });
});

describe("frames", () => {
  it("renders every registered entry once per frame", () => {
    const gpu = createNoopBackend();
    const r = acquireSharedRenderer(gpu, raf);
    r.register(makeEntry());
    r.register(makeEntry());
    flush();
    expect(gpu.calls.renderViewport).toBe(2);
  });

  it("skips a zero-size entry", () => {
    const gpu = createNoopBackend();
    const r = acquireSharedRenderer(gpu, raf);
    r.register(makeEntry());
    r.register(makeEntry(document.body, [0, 0, 0, 0]));
    flush();
    expect(gpu.calls.renderViewport).toBe(1);
  });

  it("stops rendering an entry after unregister", () => {
    const gpu = createNoopBackend();
    const r = acquireSharedRenderer(gpu, raf);
    r.register(makeEntry());
    const unregister = r.register(makeEntry());
    flush();
    expect(gpu.calls.renderViewport).toBe(2);
    unregister();
    r.requestFrame();
    flush();
    expect(gpu.calls.renderViewport).toBe(3);
  });
});

describe("redraw on movement", () => {
  it("scroll redraws: nested scroll schedules exactly one raf, coalesced", () => {
    const gpu = createNoopBackend();
    const r = acquireSharedRenderer(gpu, raf);
    r.register(makeEntry());
    r.register(makeEntry());
    flush();
    expect(gpu.calls.renderViewport).toBe(2);

    const scroller = document.createElement("div");
    document.body.appendChild(scroller);
    scroller.dispatchEvent(new Event("scroll"));
    expect(queue.length).toBe(1);
    flush();
    expect(gpu.calls.renderViewport).toBe(4);

    scroller.dispatchEvent(new Event("scroll"));
    scroller.dispatchEvent(new Event("scroll"));
    scroller.dispatchEvent(new Event("scroll"));
    expect(queue.length).toBe(1);
    flush();
    expect(gpu.calls.renderViewport).toBe(6);
  });

  it("resize redraws: a window resize schedules one frame", () => {
    const r = acquireSharedRenderer(createNoopBackend(), raf);
    r.register(makeEntry());
    flush();
    window.dispatchEvent(new Event("resize"));
    expect(queue.length).toBe(1);
  });

  it("listeners removed: after the last unregister, scroll schedules nothing", () => {
    const r = acquireSharedRenderer(createNoopBackend(), raf);
    const u1 = r.register(makeEntry());
    const u2 = r.register(makeEntry());
    u1();
    u2();
    flush();
    window.dispatchEvent(new Event("scroll"));
    document.body.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("resize"));
    expect(queue.length).toBe(0);
  });
});

describe("clipping", () => {
  it("clips to the nearest scroll parent and skips entries fully outside", () => {
    const gpu = createNoopBackend();
    const r = acquireSharedRenderer(gpu, raf);
    const panel = document.createElement("div");
    panel.style.overflow = "auto";
    document.body.appendChild(panel);
    stubRect(panel, 0, 0, 300, 400);

    r.register(makeEntry(panel, [0, -50, 300, 200]));
    r.register(makeEntry(panel, [0, 500, 300, 200]));
    flush();
    expect(gpu.calls.renderViewport).toBe(1);
    expect(gpu.rects[0]).toMatchObject({ y: 0, height: 150 });
  });
});
