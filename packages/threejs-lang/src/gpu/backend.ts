/**
 * The GPU backend: the only file in this package that touches WebGL.
 *
 * Where it sits: every Figure on the page draws through one SharedRenderer
 * (gpu/sharedRenderer.ts), and the SharedRenderer draws through one GpuBackend. Keeping WebGL
 * behind this tiny interface means tests (jsdom has no WebGL) can swap in createNoopBackend(),
 * which only counts calls, while the browser uses createWebGLBackend().
 *
 * Coordinates: a ViewportRect is in CSS pixels, relative to the browser viewport (what
 * element.getBoundingClientRect() returns). The shared canvas is fixed to the viewport, so those
 * numbers map straight onto the canvas. The one twist is the y axis: the page measures y down
 * from the top, while WebGL measures it up from the bottom; renderViewport flips it.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

/** A rectangle in CSS px, relative to the browser viewport (origin top-left, y grows down). */
export interface ViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GpuBackend {
  /** The single canvas every Figure is drawn into. */
  canvas: HTMLCanvasElement;
  /** Size of the drawing buffer in CSS px, plus the device pixel ratio for crisp output. */
  setSize(w: number, h: number, dpr: number): void;
  /**
   * Draw one scene into one rectangle of the canvas.
   *
   * `rect` is the scissor: pixels outside it are never touched. `full` (optional) is the
   * viewport, the rectangle the camera's image is stretched over. They differ when a Figure is
   * partly scrolled out of its panel: the image keeps its full size (no squashing) but only the
   * visible part (`rect`) is painted. When `full` is omitted, `rect` is used for both.
   */
  renderViewport(
    scene: THREE.Scene,
    camera: THREE.Camera,
    rect: ViewportRect,
    full?: ViewportRect,
  ): void;
  /** Make the whole canvas transparent again (done once at the start of every frame). */
  clear(): void;
  /**
   * The shared environment map every Figure's materials reflect (a soft virtual studio), or null
   * when the backend can't make one (tests). Built once on first use; owned by the backend.
   */
  environment?(): THREE.Texture | null;
  /** Free the WebGL context and its GPU memory. */
  dispose(): void;
}

/*
 * What is a "scissored viewport"?
 *
 * WebGL has two rectangles that limit drawing:
 *   - the viewport: where the camera's image is mapped. The camera renders a picture and WebGL
 *     stretches it to fill this rectangle.
 *   - the scissor: a stencil. With the scissor test on, any pixel outside it is thrown away,
 *     including clears.
 * By setting both to a Figure's on-screen box, one big canvas can hold many independent
 * pictures, each painted only inside its own box. That is how several Figures share one canvas.
 */

/** The real backend: a three.js WebGLRenderer on a fixed, full-viewport, click-through canvas. */
export function createWebGLBackend(): GpuBackend {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // Allow per-part cutaways (`options.cut`) to slice meshes with a THREE.Plane.
  renderer.localClippingEnabled = true;
  // We clear once per frame ourselves (clear()), then paint each Figure in turn. Auto-clearing
  // inside render() would be redundant.
  renderer.autoClear = false;
  renderer.setScissorTest(true);
  // Alpha 0: the canvas is see-through everywhere no Figure paints.
  renderer.setClearColor(0x000000, 0);

  const canvas = renderer.domElement;
  // Fixed over the whole browser viewport; clicks pass through to the page underneath. The
  // z-index is a CSS variable so a host page can move the 3D layer above or below its own UI.
  Object.assign(canvas.style, {
    position: "fixed",
    top: "0",
    left: "0",
    width: "100vw",
    height: "100vh",
    pointerEvents: "none",
    zIndex: "var(--oui3-canvas-z, 10)",
  });

  // Canvas height in CSS px, needed to flip y into WebGL's bottom-left origin.
  let cssHeight = 0;
  const toGl = (r: ViewportRect) => ({
    x: r.x,
    y: cssHeight - r.y - r.height,
    width: r.width,
    height: r.height,
  });

  // An environment map is a picture of the surroundings that shiny materials reflect. PMREM
  // ("prefiltered mipmapped radiance environment map") pre-blurs it at several roughness levels,
  // so rough metal reflects a soft blur and chrome a sharp image. Built once, shared by all.
  let envMap: THREE.Texture | null = null;

  return {
    canvas,
    environment() {
      if (!envMap) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const room = new RoomEnvironment();
        envMap = pmrem.fromScene(room, 0.04).texture;
        room.dispose();
        pmrem.dispose();
      }
      return envMap;
    },
    setSize(w, h, dpr) {
      cssHeight = h;
      renderer.setPixelRatio(dpr);
      // updateStyle=false: the CSS size stays 100vw/100vh as set above.
      renderer.setSize(w, h, false);
    },
    renderViewport(scene, camera, rect, full) {
      // three's setViewport/setScissor take CSS px and multiply by the pixel ratio themselves.
      const v = toGl(full ?? rect);
      const s = toGl(rect);
      renderer.setViewport(v.x, v.y, v.width, v.height);
      renderer.setScissor(s.x, s.y, s.width, s.height);
      // Fresh depth inside this Figure's box only (the scissor limits the clear), so one
      // Figure's depth never hides another's parts.
      renderer.clearDepth();
      renderer.render(scene, camera);
    },
    clear() {
      // A Figure's background colour is drawn as a clear inside its box, and three.js leaves
      // it as the clear colour. Reset to transparent first, or this wipe paints the whole page.
      renderer.setClearColor(0, 0);
      // The scissor also limits clears, so turn it off to wipe the entire canvas.
      renderer.setScissorTest(false);
      renderer.clear(true, true, true);
      renderer.setScissorTest(true);
    },
    dispose() {
      envMap?.dispose();
      renderer.dispose();
      // Ask the browser to free the context now instead of waiting for garbage collection.
      renderer.forceContextLoss();
    },
  };
}

/** Test backend: never touches WebGL; counts calls and remembers the rects it was given. */
export function createNoopBackend(): GpuBackend & {
  calls: { renderViewport: number; dispose: number };
  /** Every scissor rect passed to renderViewport, in call order. */
  rects: ViewportRect[];
  /** The last size passed to setSize, or null before the first frame. */
  size: { w: number; h: number; dpr: number } | null;
} {
  const backend = {
    canvas: document.createElement("canvas"),
    calls: { renderViewport: 0, dispose: 0 },
    rects: [] as ViewportRect[],
    size: null as { w: number; h: number; dpr: number } | null,
    setSize(w: number, h: number, dpr: number) {
      backend.size = { w, h, dpr };
    },
    renderViewport(_scene: THREE.Scene, _camera: THREE.Camera, rect: ViewportRect) {
      backend.calls.renderViewport++;
      backend.rects.push({ ...rect });
    },
    clear() {},
    dispose() {
      backend.calls.dispose++;
    },
  };
  return backend;
}
