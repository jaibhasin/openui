/**
 * uiLibrary: the spec test library's 12 components (spec/fixtures/1.0/library.json), plus
 * Slider, Toggle, Tabs and Timer, and the standard functions. Root: Stack.
 *
 * Stack, Card and Form hold the same "content" union the spec library uses (every one of the
 * 12, in its order) plus the four new ones; each tab of a Tabs holds that union too.
 */
import { z } from "zod/v4";
import { standardFunctions } from "../functions/standard";
import { createLibrary, type DefinedComponent } from "../library";
import { Button, CopyToClipboard } from "../ui/Button";
import { Card as BaseCard } from "../ui/Card";
import { Form as BaseForm } from "../ui/Form";
import { Input } from "../ui/Input";
import { Metric } from "../ui/Metric";
import { Select, SelectItem } from "../ui/Select";
import { Slider } from "../ui/Slider";
import { Stack as BaseStack } from "../ui/Stack";
import { Col, Table } from "../ui/Table";
import { makeTabs } from "../ui/Tabs";
import { Tag } from "../ui/Tag";
import { Text } from "../ui/Text";
import { Timer } from "../ui/Timer";
import { Toggle } from "../ui/Toggle";
import { slotted, unionOf } from "./slotted";

const children = () => z.array(uiChildUnion());

export const Stack = slotted(BaseStack, { children });
export const Card = slotted(BaseCard, { children: () => children().optional() });
export const Form = slotted(BaseForm, { children });
export const Tabs = makeTabs(() => uiChildUnion());

/** What a Stack, Card, Form or tab can hold, in the spec library's order, then the new four. */
export const uiContent: readonly DefinedComponent[] = [
  Stack,
  Card,
  Text,
  Tag,
  Metric,
  Button,
  Form,
  Input,
  Select,
  SelectItem,
  Table,
  Col,
  Slider,
  Toggle,
  Tabs,
  Timer,
];

/**
 * A fresh union for each slot: zod hoists a schema object used in several places into an
 * anonymous `$defs/__schema0`, which lang-core's validation does not follow. One union per prop
 * keeps the children inline as `anyOf`, exactly like the spec library.
 */
function uiChildUnion(): z.ZodType {
  return unionOf(uiContent);
}

export const uiLibrary = createLibrary({
  components: [...uiContent],
  componentGroups: [
    { name: "Layout", components: ["Stack", "Card", "Tabs"] },
    { name: "Display", components: ["Text", "Tag", "Metric", "Table", "Col"] },
    {
      name: "Forms and controls",
      components: ["Form", "Input", "Select", "SelectItem", "Slider", "Toggle", "Button"],
    },
    { name: "Time", components: ["Timer"] },
  ],
  actions: [CopyToClipboard],
  functions: standardFunctions,
  root: "Stack",
});
