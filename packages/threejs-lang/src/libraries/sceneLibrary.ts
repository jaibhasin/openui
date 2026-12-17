/**
 * sceneLibrary: every 3D and sketch component. Root: Figure.
 *
 * Where things may go:
 *   Figure.children, Group.children   parts, Group, Repeat, Label, Arrow3D, Flow, Note, Badge
 *   Repeat.part                       one shape or Group (the thing to copy)
 *   Paper.children                    Node, Arrow, Sketch, Badge, Note, Photo, Figure
 */
import { z } from "zod/v4";
import { createLibrary, type DefinedComponent } from "../library";
import { Arrow3D } from "../scene/callouts/Arrow3D";
import { Label } from "../scene/callouts/Label";
import { Figure as BaseFigure } from "../scene/Figure";
import { Group as BaseGroup } from "../scene/Group";
import { Flow } from "../scene/motion/Flow";
import { Badge } from "../scene/notes/Badge";
import { Note } from "../scene/notes/Note";
import { Box, Cyl, Gear, Helix, Plane, Sphere, Torus } from "../scene/parts/primitives";
import { Extrude, Lathe, Tube } from "../scene/parts/profiles";
import { Repeat as BaseRepeat } from "../scene/Repeat";
import { Arrow } from "../sketch/Arrow";
import { Node } from "../sketch/Node";
import { Paper as BasePaper } from "../sketch/Paper";
import { Photo } from "../sketch/Photo";
import { Sketch } from "../sketch/Sketch";
import { slotted, unionOf } from "./slotted";

/** The shapes: one lit mesh each. */
export const shapes: readonly DefinedComponent[] = [
  Box,
  Cyl,
  Sphere,
  Torus,
  Plane,
  Tube,
  Lathe,
  Extrude,
  Gear,
  Helix,
];

// A fresh union per slot (see uiLibrary.ts: a shared one is hoisted to an anonymous $def).
const lazy = (list: () => readonly DefinedComponent[]) => () => unionOf(list());

const sceneItems = lazy(() => [...shapes, Group, Repeat, Label, Arrow3D, Flow, Note, Badge]);
const copyable = lazy(() => [...shapes, Group]);
const paperItems = lazy(() => [Node, Arrow, Sketch, Badge, Note, Photo, Figure]);

export const Figure = slotted(BaseFigure, { children: () => z.array(sceneItems()) });
export const Group = slotted(BaseGroup, { children: () => z.array(sceneItems()) });
export const Repeat = slotted(BaseRepeat, { part: () => copyable() });
export const Paper = slotted(BasePaper, { children: () => z.array(paperItems()) });

/** Every scene and sketch component, in prompt order. */
export const sceneComponents: readonly DefinedComponent[] = [
  Figure,
  ...shapes,
  Group,
  Repeat,
  Label,
  Arrow3D,
  Flow,
  Note,
  Badge,
  Paper,
  Node,
  Arrow,
  Sketch,
  Photo,
];

export const sceneGroups = [
  { name: "3D figure", components: ["Figure"] },
  { name: "Shapes", components: shapes.map((c) => c.name) },
  { name: "Assemblies", components: ["Group", "Repeat"] },
  { name: "Callouts and motion", components: ["Label", "Arrow3D", "Flow", "Note", "Badge"] },
  { name: "Sketch diagrams and photos", components: ["Paper", "Node", "Arrow", "Sketch", "Photo"] },
];

export const sceneLibrary = createLibrary({
  components: [...sceneComponents],
  componentGroups: sceneGroups,
  root: "Figure",
});
