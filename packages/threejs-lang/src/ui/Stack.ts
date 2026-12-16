/**
 * Stack: the UI library's root and basic layout box — its children in a column or a row.
 *
 * Where it sits: an "html" component (see library.ts). It is its own child host, so the
 * reconciler mounts `props.children` straight into its <div>; CSS flexbox does the layout.
 *
 * The children slot accepts anything for now; the libraries (Task 22) assemble the exact union
 * of components allowed inside a Stack.
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";

const stackProps = z.object({
  children: z.array(z.any()),
  direction: z.enum(["row", "column"]).optional(),
});
type StackProps = z.infer<typeof stackProps>;

const stack: ThreeComponent<StackProps, HTMLDivElement> = {
  kind: "html",
  create() {
    const el = document.createElement("div");
    el.className = "oui3-stack";
    return el;
  },
  update(el, props) {
    const row = props.direction === "row";
    el.classList.toggle("oui3-stack--row", row);
    el.classList.toggle("oui3-stack--column", !row);
  },
  dispose() {},
  childHost: (el) => ({ layer: "html", parent: el }),
};

export const Stack = defineComponent({
  name: "Stack",
  props: stackProps,
  description:
    "Lays out children in a column (default) or a row; use it as the root and to group things side by side.",
  component: stack,
});
