// Tests for the assembled libraries (uiLibrary, sceneLibrary, threeLibrary) and the prompt.
import { createParser } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import specText from "../../../../spec/fixtures/1.0/library.json?raw";
import { standardFunctions } from "../functions/standard";
import { fullPromptOptions, promptOptions } from "../libraries/promptOptions";
import { sceneLibrary } from "../libraries/sceneLibrary";
import { scenePromptLibrary, threeLibrary } from "../libraries/threeLibrary";
import { uiLibrary } from "../libraries/uiLibrary";
import { parseMaterial } from "../scene/materials";

const specLibrary = JSON.parse(specText) as {
  schema: { $defs: Record<string, { properties?: object; required?: string[] }> };
};

const SPEC_COMPONENTS = [
  "Stack",
  "Card",
  "Text",
  "Tag",
  "Metric",
  "Button",
  "Form",
  "Input",
  "Select",
  "SelectItem",
  "Table",
  "Col",
];

/** spec/language.md 1.3: names a library must not use (built-ins and actions without the @). */
const RESERVED = [
  "true",
  "false",
  "null",
  "Query",
  "Mutation",
  "Action",
  "Count",
  "First",
  "Last",
  "Sum",
  "Avg",
  "Min",
  "Max",
  "Filter",
  "Sort",
  "Round",
  "Abs",
  "Floor",
  "Ceil",
  "Each",
  "Set",
  "Reset",
  "Run",
  "ToAssistant",
  "OpenUrl",
];

function errorsOf(
  library: { toJSONSchema(): Parameters<typeof createParser>[0] },
  text: string,
  root = "Stack",
) {
  return createParser(library.toJSONSchema(), root).parse(text).meta.errors;
}

describe("uiLibrary", () => {
  it("matches the spec library's 12 components: same keys, same order, same required", () => {
    const defs = uiLibrary.toJSONSchema().$defs!;
    for (const name of SPEC_COMPONENTS) {
      const ours = defs[name] as { properties?: object; required?: string[] };
      const spec = specLibrary.schema.$defs[name]!;
      expect(Object.keys(ours.properties ?? {}), name).toEqual(Object.keys(spec.properties ?? {}));
      expect(ours.required ?? [], name).toEqual(spec.required ?? []);
    }
  });

  it("holds the spec's children union plus Slider, Toggle, Tabs and Timer", () => {
    const defs = uiLibrary.toJSONSchema().$defs! as Record<string, any>;
    const refs = (name: string) =>
      (defs[name].properties.children.items.anyOf as { $ref: string }[]).map((r) =>
        r.$ref.split("/").pop(),
      );
    for (const name of ["Stack", "Card", "Form"]) {
      expect(refs(name)).toEqual([...SPEC_COMPONENTS, "Slider", "Toggle", "Tabs", "Timer"]);
    }
  });

  it("is unchanged by building threeLibrary", async () => {
    const before = JSON.stringify(uiLibrary.toJSONSchema());
    expect(threeLibrary.components.Figure).toBeDefined();
    expect(JSON.stringify(uiLibrary.toJSONSchema())).toBe(before);
    expect(uiLibrary.components.Figure).toBeUndefined();
  });
});

describe("threeLibrary", () => {
  const scenePrompt = scenePromptLibrary.prompt(promptOptions);
  const fullPrompt = threeLibrary.prompt(fullPromptOptions);

  it("the scene prompt teaches the figure and a short control set", () => {
    for (const s of [
      "Figure(",
      "Box(",
      "Lathe(",
      "Group(",
      "Repeat(",
      "Label(",
      "Arrow3D(",
      "Flow(",
      "Stack(",
      "Text(",
      "Button(",
      "Slider(",
      "Toggle(",
    ]) {
      expect(scenePrompt).toContain(s);
    }
    for (const s of ["Table(", "Form(", "Select(", "Tabs(", "Card(", "Paper(", "Node(", "Photo("]) {
      expect(scenePrompt).not.toContain(s);
    }
    expect(scenePrompt).not.toContain("Shape toolkit:");
    expect(scenePrompt).toContain("at most four Labels");
    expect(scenePrompt).not.toContain("4–6");
  });

  it("the full prompt still teaches both libraries", () => {
    for (const s of ["Figure(", "Box(", "Paper(", "Node(", "Stack(", "Table(", "Form("]) {
      expect(fullPrompt).toContain(s);
    }
    expect(fullPrompt).toContain("Pattern — a sketch diagram");
    expect(fullPrompt).not.toContain("Shape toolkit:");
  });

  it("the full prompt teaches the standard functions and Timer; the scene prompt stays without", () => {
    for (const { name } of standardFunctions) {
      expect(fullPrompt).toContain(`@${name}(`);
      expect(scenePrompt).not.toContain(`@${name}(`);
    }
    expect(fullPrompt).toContain("Timer(");
    expect(scenePrompt).not.toContain("Timer(");
  });

  it("uses no reserved name for a component or action", () => {
    const names = [
      ...Object.keys(threeLibrary.components),
      ...Object.keys(threeLibrary.actions ?? {}),
      ...Object.keys(threeLibrary.functions ?? {}),
      ...Object.keys(sceneLibrary.components),
    ];
    for (const name of names) expect(RESERVED).not.toContain(name);
  });

  it("parses a Figure in a Stack, a Card, a Form and a tab", () => {
    const fig = 'Figure("t", [Box([1,1,1])])';
    for (const text of [
      `root = Stack([${fig}])`,
      `root = Stack([Card("c", [${fig}])])`,
      `root = Stack([Form("f", [${fig}])])`,
      `root = Stack([Tabs([{value: "a", label: "A", children: [${fig}]}])])`,
    ]) {
      expect(errorsOf(threeLibrary, text), text).toEqual([]);
    }
  });

  it("parses Paper, Photo and Note in the UI, and sketch items in a Paper", () => {
    const text = `root = Stack([p, Photo("a red bicycle"), Note("hi", [0, 0])])
p = Paper("t", "h", [a, b, Arrow(a, b), Sketch("note", [10, 10]), Badge(1, [5, 5])])
a = Node("A", [10, 10])
b = Node("B", [200, 10])`;
    expect(errorsOf(threeLibrary, text)).toEqual([]);
  });

  it("every worked example parses with no errors, and uses real materials", () => {
    for (const example of promptOptions.examples!) {
      const code = example.split("\n").slice(1).join("\n");
      expect(errorsOf(scenePromptLibrary, code), example.split("\n")[0]).toEqual([]);
      for (const m of code.matchAll(/"((?:paint|glow|wire):#[0-9A-Fa-f]{6}|[a-z]+)"/g)) {
        const spec = m[1]!;
        // Only check strings in material position: presets are bare lowercase words.
        if (/^(paint|glow|wire):/.test(spec)) expect(parseMaterial(spec), spec).toBeTruthy();
      }
    }
    for (const example of fullPromptOptions.examples!) {
      const code = example.split("\n").slice(1).join("\n");
      expect(errorsOf(threeLibrary, code), example.split("\n")[0]).toEqual([]);
    }
  });

  it("shows each part's own options, keeping the argument order", () => {
    expect(scenePrompt).toMatch(
      /Cyl\(r\?: number, h\?: number, at\?: Vec3, mat\?: string, options\?: \{[^}]*axis\?: "x" \| "y" \| "z", rTop\?: number/,
    );
    expect(scenePrompt).toMatch(
      /Lathe\(profile: Vec2\[\], at\?: Vec3, mat\?: string, options\?: \{axis\?:/,
    );
  });

  it("steers output to the mechanism, compact parts and big shapes first", () => {
    expect(scenePrompt).toContain("how it works");
    expect(scenePrompt).toMatch(/skip small details that don't make the explanation better/);
    expect(scenePrompt).toMatch(/Compact parts, fewer tokens/);
    for (const part of ["Repeat(", "options.mirror", "Gear", "Helix", "Lathe"]) {
      expect(scenePrompt).toContain(part);
    }
    expect(scenePrompt).toMatch(/Big shapes first/);
    // No hard minimum that would push the model into padding a scene with filler parts.
    expect(scenePrompt).not.toContain("18–45");
  });

  it("is general: no worked scene of a real subject, and guidance names no particular object", () => {
    // The patterns use placeholder text in their titles and labels.
    for (const example of [...promptOptions.examples!, ...fullPromptOptions.examples!]) {
      for (const m of example.matchAll(/(?:Figure|Paper|Label\(\w+,|Node)\("([^"]*)"/g)) {
        expect(m[1], example.split("\n")[0]).toMatch(/^<.*>$/);
      }
    }
    // Spot-check that the rules are not tuned to one kind of subject.
    for (const word of ["lens", "motor", "turbine", "propeller", "escapement", "phone"]) {
      expect(scenePrompt.toLowerCase()).not.toContain(word);
      expect(fullPrompt.toLowerCase()).not.toContain(word);
    }
    for (const kind of ["living things", "buildings", "vehicles", "scientific", "everyday"]) {
      expect(scenePrompt).toContain(kind);
    }
  });

  it("the 3D examples write bodies first and callouts last", () => {
    for (const example of promptOptions.examples!.filter((e) => e.includes("Figure("))) {
      const lines = example.split("\n").slice(1);
      const kind = (l: string) => /^\w+ = (\w+)\(/.exec(l)?.[1];
      const callouts = new Set(["Label", "Arrow3D", "Flow", "Badge", "Note"]);
      const firstCallout = lines.findIndex((l) => callouts.has(kind(l) ?? ""));
      const parts = ["Box", "Cyl", "Sphere", "Torus", "Gear", "Helix", "Lathe", "Extrude", "Tube"];
      const lastPart = lines.reduce((last, l, i) => (parts.includes(kind(l) ?? "") ? i : last), -1);
      expect(firstCallout, example.split("\n")[0]).toBeGreaterThan(lastPart);
    }
  });

  it("the scene prompt includes the scene rules and three structures", () => {
    expect(scenePrompt).toContain("y is up");
    expect(scenePrompt).toContain("Vec3 means [x, y, z]");
    expect(scenePrompt).toContain("Pattern — a stacked machine");
    expect(scenePrompt).toContain("Pattern — a long horizontal process");
    expect(scenePrompt).not.toContain("Pattern — a sketch diagram");
  });
});

describe("sceneLibrary", () => {
  it("has Figure as its root and parts only inside Figure, Group and Repeat", () => {
    expect(sceneLibrary.root).toBe("Figure");
    const p = sceneLibrary.prompt();
    expect(p).toMatch(/Figure\(title\?: string, children: \(Box \| Cyl/);
    expect(p).toMatch(/Repeat\(part: Box \| Cyl/);
    expect(p).toMatch(/Paper\(title\?: string, heading\?: string, children: \(Node \| Arrow/);
  });

  it("parses a nested Group with a Repeat", () => {
    const text = `root = Figure("t", [g])
g = Group([Box([1,1,1]), Repeat(pin, 4, {line: {step: [0.1, 0, 0]}}), Group([Sphere(0.2)])])
pin = Cyl(0.02, 0.2)`;
    expect(errorsOf(sceneLibrary, text, "Figure")).toEqual([]);
  });
});
