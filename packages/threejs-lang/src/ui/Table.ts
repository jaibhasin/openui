/**
 * Table and Col: a table built column by column — `Table([Col("Part", names), Col("Mass", kg)])`.
 *
 * Where it sits: Table is an "html" component. Its `columns` arrive as Col ElementNodes (plain
 * objects with `props.label` and `props.data`); Table reads those props directly and draws the
 * header and rows itself, so Cols are never mounted as components inside it. Row r is
 * `[col0.data[r], col1.data[r], …]`; shorter columns leave empty cells.
 *
 * A cell may hold a component (e.g. a Tag). Each <td> is a child host: we hand the cell value
 * to `ctx.mountChildren`, which turns strings into text nodes and elements into components,
 * reconciled against what that cell showed before. Rows and cells are reused across updates,
 * so a streaming table grows without flicker.
 */
import { isElementNode, type ElementNode } from "@openuidev/lang-core";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import type { RenderContext } from "../reconciler/context";

const colProps = z.object({
  label: z.string(),
  data: z.array(z.any()).optional(),
});
type ColProps = z.infer<typeof colProps>;

/**
 * Col on its own renders nothing visible: it only means something inside a Table. If a model
 * puts one elsewhere, it mounts as an empty, hidden placeholder instead of failing.
 */
const col: ThreeComponent<ColProps, HTMLElement> = {
  kind: "html",
  create() {
    const el = document.createElement("span");
    el.className = "oui3-col";
    el.hidden = true;
    return el;
  },
  update() {},
  dispose() {},
};

export const Col = defineComponent({
  name: "Col",
  props: colProps,
  description: "One Table column: a header label and its cell values, top to bottom.",
  component: col,
});

const tableProps = z.object({
  columns: z.array(Col.ref),
});
type TableProps = z.infer<typeof tableProps>;

interface TableInstance {
  root: HTMLElement;
  table: HTMLTableElement;
  headRow: HTMLTableRowElement;
  body: HTMLTableSectionElement;
  /** Body cells, rows × columns, kept for reuse. */
  cells: HTMLTableCellElement[][];
}

/** What a cell shows: elements as they are, primitives as text, other values as JSON. */
function cellValue(value: unknown): unknown {
  if (value == null) return null;
  if (isElementNode(value) || typeof value === "string" || typeof value === "number") return value;
  if (Array.isArray(value) && value.every(isElementNode)) return value;
  if (typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** The Col nodes among `columns` (skips anything not yet resolved while streaming). */
function colsOf(columns: unknown): ElementNode[] {
  return (Array.isArray(columns) ? columns : []).filter(
    (c): c is ElementNode => isElementNode(c) && c.typeName === "Col",
  );
}

function render(inst: TableInstance, props: TableProps, ctx: RenderContext): void {
  const cols = colsOf(props.columns);
  const data = cols.map((c) => (Array.isArray(c.props.data) ? (c.props.data as unknown[]) : []));
  const rowCount = data.reduce((n, d) => Math.max(n, d.length), 0);

  // Header: one <th> per Col.
  while (inst.headRow.cells.length > cols.length) inst.headRow.deleteCell(-1);
  cols.forEach((c, i) => {
    const th = inst.headRow.cells[i] ?? inst.headRow.appendChild(document.createElement("th"));
    const label = c.props.label == null ? "" : String(c.props.label);
    if (th.textContent !== label) th.textContent = label;
  });

  // Drop rows and cells that are gone; unmount their contents first.
  const unmount = (td: HTMLTableCellElement) =>
    ctx.mountChildren(null, { layer: "html", parent: td });
  while (inst.cells.length > rowCount) {
    const row = inst.cells.pop()!;
    row.forEach(unmount);
    inst.body.rows[inst.cells.length]?.remove();
  }
  for (let r = 0; r < rowCount; r++) {
    const tr = inst.body.rows[r] ?? inst.body.insertRow();
    const row = (inst.cells[r] ??= []);
    while (row.length > cols.length) {
      unmount(row.pop()!);
      tr.deleteCell(-1);
    }
    for (let c = 0; c < cols.length; c++) {
      const td = (row[c] ??= tr.insertCell());
      ctx.mountChildren(cellValue(data[c]![r]), { layer: "html", parent: td });
    }
  }
}

const table: ThreeComponent<TableProps, TableInstance> = {
  kind: "html",
  // Cells may hold components (bound ones too) that must see every pass.
  updateAlways: true,
  create() {
    const root = document.createElement("div");
    root.className = "oui3-table-wrap";
    const tableEl = document.createElement("table");
    tableEl.className = "oui3-table";
    const head = tableEl.createTHead();
    const headRow = head.insertRow();
    const body = tableEl.createTBody();
    root.appendChild(tableEl);
    return { root, table: tableEl, headRow, body, cells: [] };
  },
  update(inst, props, ctx) {
    render(inst, props, ctx);
  },
  dispose() {},
  node: (inst) => inst.root,
};

export const Table = defineComponent({
  name: "Table",
  props: tableProps,
  description: "A table built from Col columns; use it for rows of comparable values.",
  component: table,
});
