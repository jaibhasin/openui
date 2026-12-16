/**
 * Card: a titled panel on grid paper that groups related content.
 *
 * Where it sits: an "html" component with a title bar and a body; the body is the child host,
 * so the reconciler mounts `props.children` there. Children are optional (a Card may hold only
 * its title while the rest streams in).
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";

const cardProps = z.object({
  title: z.string(),
  children: z.array(z.any()).optional(),
});
type CardProps = z.infer<typeof cardProps>;

interface CardInstance {
  root: HTMLElement;
  title: HTMLElement;
  body: HTMLElement;
}

const card: ThreeComponent<CardProps, CardInstance> = {
  kind: "html",
  create() {
    const root = document.createElement("section");
    root.className = "oui3-card oui3-grid-paper";
    const title = document.createElement("h3");
    title.className = "oui3-card-title";
    const body = document.createElement("div");
    body.className = "oui3-card-body";
    root.append(title, body);
    return { root, title, body };
  },
  update(inst, props) {
    const text = props.title == null ? "" : String(props.title);
    if (inst.title.textContent !== text) inst.title.textContent = text;
    inst.title.hidden = !text;
  },
  dispose() {},
  node: (inst) => inst.root,
  childHost: (inst) => ({ layer: "html", parent: inst.body }),
};

export const Card = defineComponent({
  name: "Card",
  props: cardProps,
  description: "A titled panel; use it to group a section's content under a heading.",
  component: card,
});
