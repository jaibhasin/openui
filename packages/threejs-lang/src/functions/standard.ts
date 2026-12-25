/**
 * standard.ts: the functions a program needs to change its own data.
 *
 * lang-core's built-ins (`@Count`, `@Filter`, `@Sort`, `@Sum`, …) read data and boil it down, which
 * is what a dashboard needs. They can't make a longer list, change one item, or pick at random, so
 * a program that people *use* had no way to add a to-do, place a piece on a board or shuffle cards:
 *
 *   $todos = []
 *   add = Button("Add", @Set($todos, @Concat($todos, {id: 1, text: $draft, done: false})))
 *
 * Where it sits: `uiLibrary` and `threeLibrary` register these with lang-core as library functions
 * (`createLibrary({ functions })`), so they are listed in the prompt and called with an `@`, in
 * props and inside `@Set` alike. Everything here is general: nothing knows about one kind of app.
 *
 * Two rules they all keep:
 *   - They return a new value and never change their arguments, because the arguments are the
 *     program's state.
 *   - They forgive: a missing list is an empty one, and an index outside the list changes nothing.
 *     A model writes the calls, and state can be null before it is filled.
 */
import { defineFunction, type DefinedFunction } from "@openuidev/lang-core";
import { z } from "zod/v4";

/** The longest list `@Range` makes. A typo in a size must not freeze the page. */
const MAX_RANGE = 10_000;
const RADIANS = Math.PI / 180;

const list = () => z.array(z.any());
/** A list that may still be null, such as `$deck` before it is dealt. */
const maybeList = () => list().nullish();
const asList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
const text = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value);

// ─── Lists ───

const range = defineFunction({
  name: "Range",
  description: "The numbers 0, 1, … up to count - 1; use it with @Each to get an index",
  params: z.object({ count: z.number() }),
  returns: list(),
  fn: ({ count }) =>
    Array.from({ length: Math.min(MAX_RANGE, Math.max(0, Math.floor(count))) }, (_, i) => i),
});

const concat = defineFunction({
  name: "Concat",
  description:
    "One list after the other; a single item counts as a list of one, so it also adds an item",
  params: z.object({ first: z.any().optional(), second: z.any().optional() }),
  returns: list(),
  fn: ({ first, second }) => [...asList(first), ...asList(second)],
});

const replace = defineFunction({
  name: "Replace",
  description: "The list with the item at index (from 0) replaced by value",
  params: z.object({ list: maybeList(), index: z.number(), value: z.any().optional() }),
  returns: list(),
  fn: ({ list, index, value }) =>
    asList(list).map((item, i) => (i === index ? (value ?? null) : item)),
});

const slice = defineFunction({
  name: "Slice",
  description:
    "The part of a list or text from start (from 0) up to, not including, end; negative counts from the end",
  params: z.object({ value: z.any().optional(), start: z.number(), end: z.number().optional() }),
  returns: z.any(),
  fn: ({ value, start, end }) =>
    typeof value === "string" ? value.slice(start, end) : asList(value).slice(start, end),
});

const includes = defineFunction({
  name: "Includes",
  description: "Whether a list has the item, or a text contains the words",
  params: z.object({ value: z.any().optional(), item: z.any().optional() }),
  returns: z.boolean(),
  // Loose, like == in the language: 5 is in ["5"].
  fn: ({ value, item }) =>
    typeof value === "string"
      ? value.includes(text(item))
      : asList(value).some((entry) => entry == item),
});

const shuffle = defineFunction({
  name: "Shuffle",
  description: "The list in random order; only inside @Set",
  params: z.object({ list: maybeList() }),
  returns: list(),
  fn: ({ list }) => {
    const out = [...asList(list)];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  },
});

const merge = defineFunction({
  name: "Merge",
  description: "The object with some fields changed or added, such as @Merge(task, {done: true})",
  params: z.object({ object: z.any().optional(), changes: z.any().optional() }),
  returns: z.any(),
  fn: ({ object, changes }) => ({ ...(object ?? {}), ...(changes ?? {}) }),
});

// ─── Text ───

const split = defineFunction({
  name: "Split",
  description: 'Text cut into a list at every separator; "" gives its letters',
  params: z.object({ text: z.any().optional(), separator: z.string() }),
  returns: list(),
  // Array.from, not split(""), keeps an emoji in one piece.
  fn: ({ text: value, separator }) =>
    separator === "" ? Array.from(text(value)) : text(value).split(separator),
});

const join = defineFunction({
  name: "Join",
  description: "A list as one text, with the separator between the items",
  params: z.object({ list: maybeList(), separator: z.string() }),
  returns: z.string(),
  fn: ({ list, separator }) => asList(list).map(text).join(separator),
});

const lower = defineFunction({
  name: "Lower",
  description: "Text in small letters without spaces around it, to compare what someone typed",
  params: z.object({ text: z.any().optional() }),
  returns: z.string(),
  fn: ({ text: value }) => text(value).trim().toLowerCase(),
});

// ─── Chance and time ───

const random = defineFunction({
  name: "Random",
  description: "A random whole number from min to max, both included; only inside @Set",
  params: z.object({ min: z.number(), max: z.number() }),
  returns: z.number(),
  fn: ({ min, max }) => {
    const low = Math.ceil(Math.min(min, max));
    const high = Math.floor(Math.max(min, max));
    return low + Math.floor(Math.random() * (high - low + 1));
  },
});

const two = (n: number) => String(n).padStart(2, "0");
const now = defineFunction({
  name: "Now",
  description:
    'The local time: {date: "2026-01-31", weekday: "Saturday", hour, minute, second, seconds}, where seconds counts up for ever, for measuring time',
  params: z.object({}),
  returns: z.any(),
  fn: () => {
    const at = new Date();
    return {
      date: `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`,
      weekday: at.toLocaleDateString("en-US", { weekday: "long" }),
      hour: at.getHours(),
      minute: at.getMinutes(),
      second: at.getSeconds(),
      seconds: at.getTime() / 1000,
    };
  },
});

// ─── Numbers ───

const pow = defineFunction({
  name: "Pow",
  description: "base to the power of exponent",
  params: z.object({ base: z.number(), exponent: z.number() }),
  returns: z.number(),
  fn: ({ base, exponent }) => finite(base ** exponent),
});

const sqrt = defineFunction({
  name: "Sqrt",
  description: "Square root",
  params: z.object({ number: z.number() }),
  returns: z.number(),
  fn: ({ number }) => Math.sqrt(Math.max(0, number)),
});

const sin = defineFunction({
  name: "Sin",
  description: "Sine of an angle in degrees",
  params: z.object({ degrees: z.number() }),
  returns: z.number(),
  fn: ({ degrees }) => Math.sin(degrees * RADIANS),
});

const cos = defineFunction({
  name: "Cos",
  description: "Cosine of an angle in degrees",
  params: z.object({ degrees: z.number() }),
  returns: z.number(),
  fn: ({ degrees }) => Math.cos(degrees * RADIANS),
});

/** The language has no Infinity or NaN: division by zero gives 0 there, and so does this. */
function finite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

/** Every standard function, in prompt order. */
export const standardFunctions: DefinedFunction<any, any>[] = [
  range,
  concat,
  replace,
  slice,
  includes,
  shuffle,
  merge,
  split,
  join,
  lower,
  random,
  now,
  pow,
  sqrt,
  sin,
  cos,
];
