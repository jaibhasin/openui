/**
 * `slotted`: the same component, with some props replaced by lazily built schemas.
 *
 * The component modules declare their content props loosely (`children: z.array(z.any())`),
 * because a Stack can hold a Card that holds a Stack: the modules can't import each other in a
 * circle. The libraries then say exactly what goes where, with zod getters:
 *
 *   const Stack = slotted(BaseStack, { children: () => z.array(uiChildren()) });
 *
 * A getter on the props object is zod's way of writing a recursive schema: it is only read when
 * the schema is used (when the library builds its prompt or JSON Schema), and by then every
 * component the union names exists. The prop keeps its place in the key order, so positional
 * arguments don't move.
 */
import { z } from "zod/v4";
import { defineComponent, type DefinedComponent } from "../library";

export function slotted(
  base: DefinedComponent,
  replace: Record<string, () => z.ZodType>,
): DefinedComponent {
  const baseShape = (base.props as unknown as z.ZodObject).shape as Record<string, z.ZodType>;
  const shape: Record<string, z.ZodType> = {};
  for (const key of Object.keys(baseShape)) {
    const make = replace[key];
    if (make) {
      // Build once, on first read, so every reader sees the same schema object.
      let cached: z.ZodType | undefined;
      Object.defineProperty(shape, key, {
        enumerable: true,
        configurable: true,
        get: () => (cached ??= make()),
      });
    } else {
      shape[key] = baseShape[key]!;
    }
  }
  for (const key of Object.keys(replace)) {
    if (!(key in baseShape)) throw new Error(`slotted: ${base.name} has no prop "${key}"`);
  }
  return defineComponent({
    name: base.name,
    props: z.object(shape),
    description: base.description,
    component: base.component,
  }) as unknown as DefinedComponent;
}

/** A union of the components' schemas (a single one stays itself). */
export function unionOf(components: readonly DefinedComponent[]): z.ZodType {
  const refs = components.map((c) => c.ref as unknown as z.ZodType);
  return refs.length === 1 ? refs[0]! : z.union(refs as [z.ZodType, z.ZodType, ...z.ZodType[]]);
}
