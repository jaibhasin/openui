/**
 * @openuidev/threejs-lang — public entry point.
 *
 * This file only re-exports. Everything a host app needs to render OpenUI Lang with three.js
 * (createRenderer, the component libraries, defineComponent/createLibrary) is listed here, so the
 * rest of the package can be reorganised without breaking imports.
 */

// Replaced at build time by tsdown/vitest `define`; the fallback covers other tools (e.g. tsc).
declare const __OPENUI_THREEJS_LANG_VERSION__: string;

/** The package version, e.g. "0.1.0". */
export const VERSION: string =
  typeof __OPENUI_THREEJS_LANG_VERSION__ === "string"
    ? __OPENUI_THREEJS_LANG_VERSION__
    : "0.0.0-dev";

// ─── Component contract and libraries ───

export { createLibrary, defineComponent } from "./library";
export type {
  ChildHost,
  ComponentGroup,
  DefinedComponent,
  Layer,
  Library,
  LibraryDefinition,
  LibraryExtension,
  PromptOptions,
  SubComponentOf,
  ThreeComponent,
} from "./library";
export type { PartRegistry, RenderContext } from "./reconciler/context";

// ─── Renderer ───

export type { ActionConfig, ToolProviderInput } from "@openuidev/lang-core/runtime";
export { createRenderer } from "./createRenderer";
export type { ThreeRenderer, ThreeRendererOptions } from "./createRenderer";
export { createNoopBackend, createWebGLBackend } from "./gpu/backend";
export type { GpuBackend, ViewportRect } from "./gpu/backend";

// ─── Controls ───

export { ControlError } from "./controls/use";
export type {
  ActionOrigin,
  Control,
  ControlErrorCode,
  ControlKind,
  ControlStep,
  ControlValue,
  ProgramActionEvent,
  ProgramControls,
  RunningTimer,
  UseResult,
} from "./controls/use";

// ─── Libraries ───
// The content components (Stack, Card, Form, Tabs, Figure, Group, Repeat, Paper) are exported
// from here, with their exact child unions, rather than the loose versions in their modules.

export { fullPromptOptions, promptOptions } from "./libraries/promptOptions";
export { Figure, Group, Paper, Repeat, sceneLibrary } from "./libraries/sceneLibrary";
export { slotted } from "./libraries/slotted";
export { scenePromptLibrary, threeLibrary } from "./libraries/threeLibrary";
export { Card, Form, Stack, Tabs, uiLibrary } from "./libraries/uiLibrary";

// ─── Functions ───

export { standardFunctions } from "./functions/standard";

// ─── Scene ───

export { Arrow3D } from "./scene/callouts/Arrow3D";
export { Label } from "./scene/callouts/Label";
export type { FigureHandle } from "./scene/Figure";
export { Flow } from "./scene/motion/Flow";
export { Badge } from "./scene/notes/Badge";
export { Note } from "./scene/notes/Note";
export { partOptionsSchema, vec2Schema, vec3Schema } from "./scene/parts/common";
export { Box, Cyl, Gear, Helix, Plane, Sphere, Torus } from "./scene/parts/primitives";
export { Extrude, Lathe, Tube } from "./scene/parts/profiles";

// ─── Sketch ───

export { Arrow } from "./sketch/Arrow";
export { Node } from "./sketch/Node";
export type { PaperHandle } from "./sketch/Paper";
export { Photo } from "./sketch/Photo";
export { Sketch } from "./sketch/Sketch";
export { wobble } from "./sketch/wobble";

// ─── UI ───

export { Button, CopyToClipboard } from "./ui/Button";
export { Input } from "./ui/Input";
export { Metric } from "./ui/Metric";
export { Select, SelectItem } from "./ui/Select";
export { Slider } from "./ui/Slider";
export { Col, Table } from "./ui/Table";
export { makeTabs } from "./ui/Tabs";
export { Tag } from "./ui/Tag";
export { Text } from "./ui/Text";
export { Timer } from "./ui/Timer";
export { Toggle } from "./ui/Toggle";
