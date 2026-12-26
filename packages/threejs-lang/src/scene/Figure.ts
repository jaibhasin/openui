/**
 * Figure: the bridge between the page layout and the 3D world.
 *
 * In the HTML layout a Figure is an ordinary block (a title bar plus a viewport box). Inside it
 * lives a three.js *scene graph*: a tree of Object3Ds where each node has a position, rotation
 * and scale relative to its parent, so moving a group moves everything in it. The Figure owns:
 *
 *   scene    the tree's top, with lights and an environment map (what shiny parts reflect)
 *   root     a Group under the scene where the model's parts mount (and which spins)
 *   camera   a perspective camera that auto-frames the parts (autoFrame.ts)
 *   css2d    a CSS2DRenderer: an HTML layer over the viewport where Labels, Notes and any UI
 *            component placed inside the Figure float at 3D positions
 *   orbit    OrbitControls: drag to rotate, scroll to zoom, once streaming has ended
 *
 * The Figure doesn't own a WebGL canvas. It registers its viewport box with the page's shared
 * renderer (gpu/sharedRenderer.ts), which each frame paints this scene into exactly that
 * rectangle of one shared canvas.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, type CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { z } from "zod/v4";
import type { ViewportRect } from "../gpu/backend";
import type { SharedRenderer } from "../gpu/sharedRenderer";
import { defineComponent, type ThreeComponent } from "../library";
import { prefersReducedMotion, tween } from "../loop/tween";
import { createTypewriter, type Typewriter } from "../loop/typewriter";
import type { RenderContext } from "../reconciler/context";
import { fitCamera, measurePartCorners, measureParts } from "./autoFrame";
import { createContactShadow, type ContactShadow } from "./contactShadow";
import { createOutlineMaterial, setOutlineWidth } from "./outline";
import { syncOutline, type PartInstance } from "./parts/common";

/** What a Figure offers the parts inside it (via `ctx.figure`). */
export interface FigureHandle {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Where parts mount. */
  root: THREE.Group;
  /** The HTML overlay's registry of floating elements. */
  css2d: {
    add(obj: CSS2DObject): void;
    remove(obj: CSS2DObject): void;
    /** The CSS2DObject the reconciler wrapped `el` in, if any. */
    objectFor(el: Element): CSS2DObject | undefined;
  };
  /** The viewport's last known size in CSS px (0×0 before the first layout). */
  size(): { width: number; height: number };
  /** The viewport box. */
  element: HTMLElement;
  /** Parts call this after a geometry or transform change; the camera re-frames. */
  boundsChanged(): void;
  /** Which side of the object a world point is on, as seen by the camera (Label placement). */
  sideOf(worldPoint: THREE.Vector3): "left" | "right";
  /** The ink outline: whether it's on, and the one ink material all parts' hulls share. */
  outline: { enabled: boolean; material: THREE.ShaderMaterial };
  /** The latest framed bounds (root space), or an empty box before the first part. */
  bounds(): THREE.Box3;
  /** The orbit controls (enabled only after streaming ends). */
  controls: OrbitControls;
  /** Subscribe to every drawn frame of this Figure (after the camera moved); returns unsubscribe. */
  onRender(fn: () => void): () => void;
}

export const figureOptionsSchema = z.object({
  /** Degrees the camera looks down from (about x). */
  tilt: z.number().optional(),
  /**
   * Degrees the camera stands to the right of the front. 0 looks straight at it, as at a game board.
   * Default: a little to the right when `tilt` is given, which shows more of an object.
   */
  turn: z.number().optional(),
  /** Turntable speed in revolutions per 10 s. */
  spin: z.number().optional(),
  /** Viewport height in CSS px (default 360). */
  height: z.number().optional(),
  /** A CSS colour painted behind the parts (default: transparent). */
  background: z.string().optional(),
  /** The ink outline on parts (default true). */
  outline: z.boolean().optional(),
  /** A soft contact shadow under the object (default true). */
  shadow: z.boolean().optional(),
});

const figureProps = z.object({
  title: z.string().optional(),
  children: z.array(z.any()),
  options: figureOptionsSchema.optional(),
});

type FigureProps = z.infer<typeof figureProps>;

interface FigureInstance {
  /** The soft shadow under the object (outside `root`, so it neither spins nor is measured). */
  shadow: ContactShadow;
  el: HTMLElement;
  titleEl: HTMLElement;
  /** Types the title out while the reply streams. */
  titleTyper: Typewriter;
  viewport: HTMLElement;
  handle: FigureHandle;
  shared: SharedRenderer;
  unregister: () => void;
  controls: OrbitControls;
  css2d: CSS2DRenderer;
  /** True once the user dragged: auto-framing stops moving the camera. */
  userMoved: boolean;
  /** False until the first fit (which jumps; later fits ease). */
  framed: boolean;
  cancelCameraTween: () => void;
  stopSpin: () => void;
  spin: number;
  disposeExtras: () => void;
  disposed: boolean;
  /** Store the latest measured bounds (reframe). */
  setBounds(box: THREE.Box3): void;
  /** Which edges of this Figure hold callout Labels (only those sides reserve room). */
  labelEdges(): { left: boolean; right: boolean; above: boolean; below: boolean };
  /** Apply a viewport size: camera aspect and the CSS2D layer. */
  resize(width: number, height: number): void;
}

const DEFAULT_HEIGHT = 360;
const DEFAULT_TILT = 18;
/** Radians. */
const DEFAULT_TURN = 0.5;
const FRAME_MS = 400;

/** The ink colour from the theme (read once per Figure). */
function inkColour(el: Element): string {
  const value = getComputedStyle(el).getPropertyValue("--oui3-ink").trim();
  return value || "#2b2a28";
}

const figure: ThreeComponent<FigureProps, FigureInstance> = {
  kind: "html",

  create(ctx) {
    const el = document.createElement("figure");
    el.className = "oui3-figure";
    const titleEl = document.createElement("figcaption");
    titleEl.className = "oui3-figure-title oui3-grid-paper";
    const viewport = document.createElement("div");
    viewport.className = "oui3-figure-viewport oui3-interactive";
    viewport.style.height = `${DEFAULT_HEIGHT}px`;
    el.append(titleEl, viewport);

    const scene = new THREE.Scene();
    const root = new THREE.Group();
    root.name = "figure-root";
    scene.add(root);

    // Lights: the environment map does most of the work (soft, all-round light that metal
    // reflects); a key light gives shape and a fill keeps the shadow side readable.
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(3, 5, 4);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.5);
    fill.position.set(-4, 2, -3);
    const hemi = new THREE.HemisphereLight(0xffffff, 0xd8cfbf, 0.35);
    scene.add(key, fill, hemi);
    const contactShadow = createContactShadow();
    scene.add(contactShadow.mesh);

    const shared = ctx.sharedRenderer();
    scene.environment = shared.environment();
    scene.environmentIntensity = 0.9;

    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 2000);
    const tilt = THREE.MathUtils.degToRad(DEFAULT_TILT);
    camera.position.set(0, Math.sin(tilt) * 4, Math.cos(tilt) * 4);
    camera.lookAt(0, 0, 0);

    // CSS2DRenderer: positions HTML elements over the viewport where their 3D anchors project.
    // It sits above the shared canvas (z-index + 1) so labels draw on top of the 3D.
    const css2d = new CSS2DRenderer();
    Object.assign(css2d.domElement.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
      zIndex: "calc(var(--oui3-canvas-z, 10) + 1)",
    });
    css2d.domElement.className = "oui3-figure-labels";
    viewport.append(css2d.domElement);

    const floating = new Set<CSS2DObject>();
    const renderHooks = new Set<() => void>();
    let bounds = new THREE.Box3();
    const viewportSize = { width: 0, height: 0 };

    const outlineMaterial = createOutlineMaterial(inkColour(viewport));
    const controls = new OrbitControls(camera, viewport);
    controls.enableDamping = false;
    controls.enabled = !ctx.view.isStreaming;

    const inst = {} as FigureInstance;
    let reframeQueued = false;

    const handle: FigureHandle = {
      scene,
      camera,
      root,
      element: viewport,
      outline: { enabled: true, material: outlineMaterial },
      css2d: {
        // A callout changes how much side room the framing keeps, so reframe when one comes or goes.
        add: (obj) => {
          floating.add(obj);
          handle.boundsChanged();
        },
        remove: (obj) => {
          floating.delete(obj);
          handle.boundsChanged();
        },
        objectFor: (el) => [...floating].find((obj) => obj.element === el),
      },
      boundsChanged() {
        // Many parts change in one pass: measure once, on the next microtask.
        if (reframeQueued) return;
        reframeQueued = true;
        queueMicrotask(() => {
          reframeQueued = false;
          if (!inst.disposed) reframe(inst, ctx);
        });
      },
      sideOf(point) {
        const centre = bounds.isEmpty()
          ? new THREE.Vector3()
          : bounds.getCenter(new THREE.Vector3());
        root.localToWorld(centre);
        const a = point.clone().project(camera);
        const b = centre.project(camera);
        return a.x < b.x ? "left" : "right";
      },
      controls,
      bounds: () => bounds,
      size: () => viewportSize,
      onRender(fn) {
        renderHooks.add(fn);
        return () => void renderHooks.delete(fn);
      },
    };

    Object.assign(inst, {
      el,
      titleEl,
      titleTyper: createTypewriter(ctx.loop, (text) => (titleEl.textContent = text)),
      viewport,
      handle,
      shared,
      controls,
      css2d,
      userMoved: false,
      framed: false,
      disposed: false,
      cancelCameraTween: () => {},
      shadow: contactShadow,
      stopSpin: () => {},
      spin: 0,
    });
    inst.setBounds = (b) => void (bounds = b);
    inst.labelEdges = () => {
      let left = false;
      let right = false;
      let above = false;
      let below = false;
      for (const obj of floating) {
        if (!obj.element.classList.contains("oui3-label")) continue;
        const place = obj.element.dataset.place;
        if (place === "above") above = true;
        else if (place === "below") below = true;
        else if (place === "left") left = true;
        else if (place === "right") right = true;
        else {
          // `auto` labels can land on either side.
          left = true;
          right = true;
        }
      }
      return { left, right, above, below };
    };

    const resize = (width: number, height: number) => {
      // A hidden tab or collapsed panel reports 0: keep the last good aspect (never NaN).
      if (!(width > 0) || !(height > 0)) return;
      const aspect = width / height;
      if (camera.aspect !== aspect) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }
      viewportSize.width = width;
      viewportSize.height = height;
      css2d.setSize(width, height);
    };
    inst.resize = resize;

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        for (const entry of entries) resize(entry.contentRect.width, entry.contentRect.height);
        handle.boundsChanged();
        shared.requestFrame();
      });
      observer.observe(viewport);
    }

    controls.addEventListener("start", () => {
      inst.userMoved = true;
      inst.cancelCameraTween();
    });
    controls.addEventListener("change", () => shared.requestFrame());

    inst.unregister = shared.register({
      element: viewport,
      scene,
      camera,
      visible: true,
      beforeRender(rect: ViewportRect) {
        resize(rect.width, rect.height);
        for (const fn of [...renderHooks]) fn();
        css2d.render(scene, camera);
      },
    });

    inst.disposeExtras = () => {
      contactShadow.dispose();
      observer?.disconnect();
      outlineMaterial.dispose();
      css2d.domElement.remove();
      floating.clear();
      renderHooks.clear();
    };
    return inst;
  },

  update(inst, props, ctx, prev) {
    const options = figureOptionsSchema.catch({}).parse(props.options ?? {});
    const prevOptions = figureOptionsSchema.catch({}).parse(prev.options ?? {});

    inst.titleTyper.set(props.title ?? "", ctx.view.isStreaming);
    inst.titleEl.hidden = !props.title;

    const height = clampHeight(options.height);
    inst.viewport.style.height = `${height}px`;

    inst.handle.scene.background = options.background
      ? new THREE.Color(safeColour(options.background))
      : null;
    (inst.shadow.mesh.material as THREE.Material).visible = options.shadow !== false;
    const outline = options.outline !== false;
    if (outline !== inst.handle.outline.enabled) {
      inst.handle.outline.enabled = outline;
      // Parts only re-check their outline in their own update, which doesn't run when only this
      // option changes: add or remove every existing part's hull here.
      const partCtx = { ...ctx, figure: inst.handle };
      inst.handle.root.traverse((obj) => {
        const part = obj.userData.oui3Part as PartInstance | undefined;
        if (part) syncOutline(part, partCtx);
      });
      ctx.loop.invalidate();
    }

    // Orbit only once the reply has finished streaming (the spec disables interactions).
    inst.controls.enabled = !ctx.view.isStreaming;

    const viewChanged = options.tilt !== prevOptions.tilt || options.turn !== prevOptions.turn;
    if (viewChanged && !inst.userMoved) {
      const tilt = THREE.MathUtils.degToRad(clamp(options.tilt ?? DEFAULT_TILT, -89, 89));
      const turn = Number.isFinite(options.turn)
        ? THREE.MathUtils.degToRad(options.turn!)
        : DEFAULT_TURN;
      const target = inst.controls.target;
      const distance = Math.max(inst.handle.camera.position.distanceTo(target), 1e-3);
      inst.handle.camera.position.set(
        target.x + Math.sin(turn) * Math.cos(tilt) * distance,
        target.y + Math.sin(tilt) * distance,
        target.z + Math.cos(turn) * Math.cos(tilt) * distance,
      );
      inst.handle.boundsChanged();
    }

    const spin = Number.isFinite(options.spin) ? clamp(options.spin!, -20, 20) : 0;
    if (spin !== inst.spin) {
      inst.spin = spin;
      inst.handle.boundsChanged(); // a spinning object is framed by the cylinder it sweeps
      inst.stopSpin();
      inst.stopSpin = () => {};
      if (spin !== 0 && !prefersReducedMotion()) {
        // A turntable: the parts' root turns `spin` revolutions every 10 s.
        inst.stopSpin = ctx.loop.animate((dt) => {
          inst.handle.root.rotation.y += ((Math.PI * 2 * inst.spin) / 10000) * dt;
          return true;
        });
      }
    }
    // Children were added or removed: re-measure once this pass (and the children) finish.
    inst.handle.boundsChanged();
    ctx.loop.invalidate();
  },

  dispose(inst) {
    inst.disposed = true;
    inst.titleTyper.stop();
    inst.stopSpin();
    inst.cancelCameraTween();
    inst.unregister();
    inst.controls.dispose();
    inst.disposeExtras();
  },

  node: (inst) => inst.el,
  childHost: (inst) => ({ layer: "object3d", parent: inst.handle.root }),
  childContext: (inst) => ({ figure: inst.handle }),
};

/** Measure the parts and move the camera to frame them (easing after the first time). */
function reframe(inst: FigureInstance, ctx: RenderContext): void {
  const { handle } = inst;
  const box = measureParts(handle.root);
  inst.setBounds(box);
  if (box.isEmpty()) {
    inst.shadow.fit(box, false);
    return;
  }
  const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
  inst.shadow.fit(box, inst.spin !== 0);
  setOutlineWidth(handle.outline.material, radius);
  ctx.loop.invalidate();
  if (inst.userMoved) return;

  const camera = handle.camera;
  // Reserve label room only on the edges that actually have callout tags, so a scene with
  // labels on one side (or only above/below) fills more of the viewport.
  const { width, height } = handle.size();
  const edges = inst.labelEdges();
  const sideStrip = width > 0 ? Math.min(LABEL_ROOM_PX, width * 0.16) : 0;
  const rowStrip = height > 0 ? Math.min(LABEL_ROW_PX, height * 0.1) : 0;
  const usableW =
    width > 0
      ? Math.max(1, width - (edges.left ? sideStrip : 0) - (edges.right ? sideStrip : 0))
      : 1;
  const usableH =
    height > 0
      ? Math.max(1, height - (edges.above ? rowStrip : 0) - (edges.below ? rowStrip : 0))
      : 1;
  const aspect = width > 0 && height > 0 ? usableW / usableH : camera.aspect;
  const margin = height > 0 ? FRAME_MARGIN * (height / usableH) : FRAME_MARGIN;
  const spinning = inst.spin !== 0;
  const points = spinning ? undefined : measurePartCorners(handle.root);
  const { position, target } = fitCamera(camera, box, aspect, margin, inst.controls.target, {
    spinning,
    points,
  });
  // Far plane follows the object's size, so huge and tiny objects both render.
  camera.near = Math.max(radius / 1000, 1e-4);
  camera.far = Math.max(radius * 100, 10);
  camera.updateProjectionMatrix();

  inst.cancelCameraTween();
  if (!inst.framed) {
    inst.framed = true;
    camera.position.copy(position);
    inst.controls.target.copy(target);
    camera.lookAt(target);
    return;
  }
  const fromPos = camera.position.clone();
  const fromTarget = inst.controls.target.clone();
  inst.cancelCameraTween = tween(ctx.loop, {
    from: 0,
    to: 1,
    ms: FRAME_MS,
    onUpdate(t) {
      camera.position.lerpVectors(fromPos, position, t);
      inst.controls.target.lerpVectors(fromTarget, target, t);
      camera.lookAt(inst.controls.target);
    },
  });
}

/** How much room the object leaves around itself (1.05 = 5%). */
const FRAME_MARGIN = 1.05;
/** The strip kept on a side that holds callout tags, at most (also capped at 16% of width). */
const LABEL_ROOM_PX = 110;
/** The strip kept over or under the object when above/below tags exist, at most (capped at 10%). */
const LABEL_ROW_PX = 34;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function clampHeight(h: number | undefined): number {
  return Number.isFinite(h) ? clamp(h!, 80, 2000) : DEFAULT_HEIGHT;
}

/** A colour three.js understands, else the paper colour. */
function safeColour(css: string): string {
  const c = new THREE.Color();
  try {
    c.setStyle(css);
    return css;
  } catch {
    return "#fbf8f1";
  }
}

export const Figure = defineComponent({
  name: "Figure",
  props: figureProps,
  description:
    "A 3D viewport: put 3D parts (Box, Cyl, Group, …) and their Labels in children. Use it for any physical object or 3D process.",
  component: figure,
});
