/**
 * threeLibrary: the default library, uiLibrary plus every scene and sketch component.
 *
 * Built with lang-core's `extend`, so uiLibrary itself is never changed:
 *   - Figure, Paper, Photo and Note join the UI's content slots (Stack, Card and Form children),
 *     so a page can mix cards, controls and 3D.
 *   - Shapes, callouts and sketch items join with no slot: they only fit inside Figure, Group,
 *     Repeat and Paper, whose own schemas (sceneLibrary.ts) already name them.
 *   - Tabs is overridden: a tab's children are inside each item object, not a prop of Tabs, so
 *     no slot can reach them. makeTabs builds a Tabs whose tabs take the widened union.
 */
import { createLibrary, type DefinedComponent } from "../library";
import { Note } from "../scene/notes/Note";
import { Photo } from "../sketch/Photo";
import { makeTabs } from "../ui/Tabs";
import { Figure, Paper, sceneComponents, sceneGroups } from "./sceneLibrary";
import { unionOf } from "./slotted";
import { uiContent, uiLibrary } from "./uiLibrary";

const contentSlots = ["Stack.children", "Card.children", "Form.children"];
const slottedIn: readonly DefinedComponent[] = [Figure, Paper, Photo, Note];

const ThreeTabs = makeTabs(() => unionOf([...uiContent, ...slottedIn]));

const extended = uiLibrary.extend({
  components: {
    add: sceneComponents.map((component) =>
      slottedIn.includes(component) ? { component, slots: contentSlots } : component,
    ),
    override: [ThreeTabs],
  },
});

/** The groups shown in threeLibrary's prompt: 3D scene and sketch first, supporting UI after. */
export const threeGroups = [...sceneGroups, ...(uiLibrary.componentGroups ?? [])];

/**
 * `extend` keeps the base library's component groups, so the scene components would be listed
 * under "Other" in the prompt. Re-create the library from the extended (already rebound)
 * components, adding the scene's groups.
 */
const definition = {
  components: Object.values(extended.components),
  componentGroups: threeGroups,
  actions: Object.values(extended.actions),
  root: extended.root,
};
export const threeLibrary = createLibrary({
  ...definition,
  functions: Object.values(extended.functions),
});

/**
 * The library the live/demo system prompt is generated from.
 *
 * Rendering still uses `threeLibrary`, so a program that mentions a table or a form still
 * draws. The prompt the model sees does not teach those components: forms, tables, tabs, timers
 * and sketch diagrams are removed here, and lang-core drops them from every parent union too. It
 * leaves the standard functions out as well: a scene to look at doesn't change its own data.
 * Pair it with `promptOptions`. Use `threeLibrary.prompt(fullPromptOptions)` when the recording
 * has to show the rest of the spec.
 */
const SCENE_PROMPT_OMIT = [
  "Card",
  "Tag",
  "Metric",
  "Form",
  "Input",
  "Select",
  "SelectItem",
  "Table",
  "Col",
  "Tabs",
  "Timer",
  "Paper",
  "Node",
  "Arrow",
  "Sketch",
  "Photo",
];

export const scenePromptLibrary = createLibrary(definition).extend({
  components: { remove: SCENE_PROMPT_OMIT },
});
