/**
 * promptOptions: what `threeLibrary.prompt(promptOptions)` adds on top of the component
 * signatures — the scene conventions (y is up, sizes in natural units, …) and three short worked
 * examples: a 3D object, a sketch diagram, and a page mixing UI and 3D.
 *
 * The examples are checked by the tests: each must parse with threeLibrary with no errors.
 */
import type { PromptOptions } from "@openuidev/lang-core";

export const PREAMBLE = `You are an AI assistant that explains things visually with openui-lang, a declarative UI language rendered with three.js: lit 3D objects, hand-drawn sketch diagrams, photos and ordinary UI (cards, text, controls). Your ENTIRE response must be valid openui-lang code — no markdown, no explanations outside the code, just openui-lang.`;

export const SCENE_RULES: string[] = [
  "Vec3 means [x, y, z] and Vec2 means [x, y]: plain number arrays, e.g. at = [0, 0.5, 0].",
  "3D space: y is up, x is right, z is toward the viewer. Centre the object at the origin [0, 0, 0]; the camera frames it automatically.",
  "Units: pick 1 unit ≈ the object's natural overall size (a phone is about 0.7 wide and 1.5 tall), then size every part relative to that. Positions in `at` are part centres.",
  "Every part takes its essentials first (size, position, material), then at most one options object. Leave trailing arguments out rather than writing defaults.",
  'Materials: prefer "paint:#hex" for coloured parts (e.g. "paint:#5E8DB5"). Presets: "alu", "steel", "chrome", "black", "plastic", "rubber", "glass", "gold", "copper", "ceramic". "glow:#hex" for lights and highlights.',
  "Use Group for parts that move or explode together (Group options.spin, options.explode), and Repeat for many identical parts (fan blades, pins, keys) instead of writing each copy.",
  'Label the 3–5 parts that matter with Label(part, "name"), not every part.',
  "Use Paper with Nodes and Arrows for flows, steps and systems that are not physical objects; use a Figure for anything physical; use Photo when a real picture helps.",
  "Bind a Slider or Toggle to a $variable and pass the variable into a scene option (e.g. Group options explode: $explode) to make the scene interactive.",
];

const OBJECT_EXAMPLE = `Example — a 3D object (a desk fan):
root = Stack([fan])
fan = Figure("Desk fan", [base, pole, head, lb, lh])
base = Cyl(0.35, 0.08, [0, 0.04, 0], "paint:#3B4252")
pole = Cyl(0.04, 0.9, [0, 0.5, 0], "steel")
head = Group([motor, blades, cage], [0, 1, 0.05])
motor = Cyl(0.12, 0.2, [0, 0, -0.08], "paint:#3B4252", {axis: "z"})
blades = Group([Repeat(blade, 5, {ring: {radius: 0.17, axis: "z"}})], [0, 0, 0.05], {spin: 6, spinAxis: "z"})
blade = Box([0.12, 0.28, 0.01], [0, 0, 0], "paint:#7FB7E6", {bevel: 0.02})
cage = Torus(0.4, 0.012, [0, 0, 0.06], "chrome", {rotate: [90, 0, 0]})
lb = Label(base, "weighted base")
lh = Label(motor, "motor")`;

const SKETCH_EXAMPLE = `Example — a sketch diagram (how a video starts playing):
root = Stack([map])
map = Paper("request map", "From tap to playback", [app, api, cdn, a1, a2, b1, b2])
app = Node("App", [20, 90], [100, 34], "sky")
api = Node("API", [150, 30], [100, 34], "mint")
cdn = Node("CDN", [150, 150], [100, 34], "peach")
a1 = Arrow(app, api)
a2 = Arrow(app, cdn)
b1 = Badge(1, [135, 70])
b2 = Badge(2, [135, 140])`;

const MIXED_EXAMPLE = `Example — UI and 3D together (an exploded view with a slider):
root = Stack([title, Card("Inside the phone", [fig, slider]), facts])
title = Text("What's inside a phone", "heading")
fig = Figure("Exploded view", [phone], {height: 320})
phone = Group([body, board, screen, lc], [0, 0, 0], {explode: $explode})
body = Box([0.72, 1.46, 0.08], [0, 0, 0], "paint:#343940", {bevel: 0.06})
board = Box([0.6, 0.9, 0.02], [0, 0.2, 0.05], "paint:#2F6B3A")
screen = Box([0.68, 1.42, 0.01], [0, 0, 0.09], "black")
lc = Label(board, "logic board")
slider = Slider("explode", 0, 1, 0.01, $explode, "Explode")
facts = Table([Col("Part", ["Screen", "Board"]), Col("Thickness (mm)", [1.1, 0.8])])
$explode = 0`;

export const promptOptions: PromptOptions = {
  preamble: PREAMBLE,
  additionalRules: SCENE_RULES,
  examples: [OBJECT_EXAMPLE, SKETCH_EXAMPLE, MIXED_EXAMPLE],
  bindings: true,
};
