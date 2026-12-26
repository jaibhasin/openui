/**
 * ids.ts: gives every control an id that keeps meaning the same control.
 *
 * A host lists the controls, thinks for a while (or asks an AI), and then uses one. Meanwhile a person may
 * have deleted a row or moved one up. If "#rows.3:2" were simply "the Delete of the second row", it would
 * now delete another task, with no error. So an id belongs to the item that it was given to: it moves
 * with the item, and when the item is gone the id is gone too.
 *
 * A control outside `@Each` is one call in the program, so the call's own id is enough: `#add`. Copies
 * that `@Each` makes are told apart by what they say and do. When that isn't sure enough, a copy gets a
 * new id, and the old one is refused. The host then lists again, which costs little.
 */
import type { ElementNode } from "@openuidev/lang-core";
import type { Found } from "./walk";

/** What a copy looked like when it was last seen. */
interface Copy {
  id: string;
  name: string;
  near: string;
  /** Its action, with the values of its own item written into it. */
  does: string;
}

export interface Ids {
  /**
   * The ids of these controls, in the same order. `ours`: nothing but the host's own step has happened
   * since the last call, so a list of the same length still has the same items.
   */
  of(found: Found[], root: ElementNode | null, ours?: boolean): string[];
}

export function createIds(): Ids {
  const seen = new Map<string, Copy[]>();
  /** The highest number given to a copy of each call. A number is never given twice. */
  const given = new Map<string, number>();
  const callsInLoops = new WeakMap<object, Set<string>>();

  function loopsIn(root: ElementNode | null): Set<string> {
    if (!root) return new Set();
    let calls = callsInLoops.get(root);
    if (!calls) callsInLoops.set(root, (calls = findLoops(root)));
    return calls;
  }

  function identify(call: string, found: Found[], ours: boolean): string[] {
    const before = seen.get(call) ?? [];
    const now: Copy[] = found.map((f) => ({
      id: "",
      name: f.name,
      near: f.near(),
      does: JSON.stringify(f.action) ?? "",
    }));
    const free = new Set(before);
    const take = (copy: Copy, from: Copy | undefined) => {
      if (!from) return;
      copy.id = from.id;
      free.delete(from);
    };
    const left = () => now.filter((copy) => !copy.id);
    const only = (copies: Copy[], like: Copy) => {
      const same = copies.filter((c) => c.name === like.name && c.near === like.near);
      return same.length === 1 ? same[0] : undefined;
    };
    // 1. Says and does the same.
    const key = (c: Copy) => `${c.name}\n${c.near}\n${c.does}`;
    const byKey = new Map<string, Copy[]>();
    for (const c of before) byKey.set(key(c), [...(byKey.get(key(c)) ?? []), c]);
    for (const copy of now) take(copy, byKey.get(key(copy))?.shift());
    // 2. The only one that says this: its value changed, so it does something else now.
    for (const copy of left()) {
      if (only(now, copy)) take(copy, only([...free], copy));
    }
    // 3. At the same place in a list of the same length, and still partly the same.
    if (before.length === now.length) {
      for (const [i, copy] of now.entries()) {
        const old = before[i]!;
        if (copy.id || !free.has(old)) continue;
        const alike = (copy.near !== "" && copy.near === old.near) || copy.does === old.does;
        if (ours || alike) take(copy, old);
      }
    }
    for (const copy of left()) {
      const n = (given.get(call) ?? 0) + 1;
      given.set(call, n);
      copy.id = `#${call}:${n}`;
    }
    seen.set(call, now);
    return now.map((copy) => copy.id);
  }

  return {
    of(found, root, ours = false) {
      const loops = loopsIn(root);
      const calls = new Map<string, number[]>();
      found.forEach(({ call }, i) => calls.set(call, [...(calls.get(call) ?? []), i]));
      const ids: string[] = [];
      for (const [call, at] of calls) {
        const inLoop = loops.has(found[at[0]!]!.el.componentId ?? "");
        const copies = inLoop
          ? identify(
              call,
              at.map((i) => found[i]!),
              ours,
            )
          : at.map((_, n) => (n === 0 ? `#${call}` : `#${call}:${n + 1}`));
        at.forEach((i, n) => (ids[i] = copies[n]!));
      }
      // A list that is empty now has no copies left to know again.
      for (const call of seen.keys()) if (!calls.has(call)) seen.delete(call);
      return ids;
    },
  };
}

/** The component calls inside the template of an `@Each`: each of them can make many copies. */
function findLoops(root: unknown): Set<string> {
  const calls = new Set<string>();
  const visit = (value: unknown, inLoop: boolean) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) return value.forEach((v) => visit(v, inLoop));
    const node = value as { k?: string; name?: string; args?: unknown[]; componentId?: string };
    if (inLoop && node.componentId) calls.add(node.componentId);
    const isEach = node.k === "Comp" && node.name === "Each";
    for (const child of Object.values(node)) visit(child, inLoop || isEach);
  };
  visit(root, false);
  return calls;
}
