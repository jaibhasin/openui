/**
 * Metric: a key number with its label ("Weight  1,250 g").
 *
 * Where it sits: a leaf "html" component. The number is formatted for the reader (thousands
 * separators, at most two decimals); a value that isn't a number yet (a Query still loading)
 * shows a dash instead of "NaN".
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";

const metricProps = z.object({
  label: z.string(),
  value: z.number(),
});
type MetricProps = z.infer<typeof metricProps>;

interface MetricInstance {
  root: HTMLElement;
  label: HTMLElement;
  value: HTMLElement;
}

const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

/** The number as shown: formatted, or a dash while it's missing or not numeric. */
export function formatMetric(value: unknown): string {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? formatter.format(n) : "—";
}

const metric: ThreeComponent<MetricProps, MetricInstance> = {
  kind: "html",
  create() {
    const root = document.createElement("div");
    root.className = "oui3-metric";
    const label = document.createElement("div");
    label.className = "oui3-metric-label";
    const value = document.createElement("div");
    value.className = "oui3-metric-value";
    root.append(label, value);
    return { root, label, value };
  },
  update(inst, props) {
    const label = props.label == null ? "" : String(props.label);
    if (inst.label.textContent !== label) inst.label.textContent = label;
    const value = formatMetric(props.value);
    if (inst.value.textContent !== value) inst.value.textContent = value;
  },
  dispose() {},
  node: (inst) => inst.root,
};

export const Metric = defineComponent({
  name: "Metric",
  props: metricProps,
  description:
    "A labelled key number; use it for a single figure such as a total, a size or a count.",
  component: metric,
});
