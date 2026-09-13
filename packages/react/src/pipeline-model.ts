import {
  binary,
  col,
  lit,
  stepColumns,
  uid,
  type Column,
  type Expression,
  type Step,
} from "@data-wysiwyg/data";
import type { Dataset } from "@data-wysiwyg/document";
export function createExpression(
  kind: Expression["kind"],
  columns: readonly Column[],
): Expression {
  const first = columns[0]?.id ?? "";
  switch (kind) {
    case "column":
      return col(first);
    case "literal":
      return lit(0);
    case "binary":
      return binary("+", col(first), lit(0));
    case "call":
      return { kind, fn: "lower", args: [col(first)] };
  }
}
export function createStep(
  kind: Step["kind"],
  columns: readonly Column[],
  datasets: Dataset[],
  datasetId: string,
): Step {
  const id = uid(),
    first = columns[0]?.id ?? "";
  switch (kind) {
    case "select":
      return { id, kind, columns: columns.map((c) => c.id) };
    case "filter":
      return { id, kind, expression: binary("==", col(first), lit("")) };
    case "sort":
      return { id, kind, column: first, descending: false };
    case "derive":
      return {
        id,
        kind,
        column: { id: uid(), name: "Calculated", type: "number" },
        expression: binary(
          "*",
          col(columns.find((c) => c.type === "number")?.id ?? first),
          lit(2),
        ),
      };
    case "group":
      return {
        id,
        kind,
        keys: first ? [first] : [],
        aggregates: [{ id: uid(), name: "Count", op: "count" }],
      };
    case "join":
      return {
        id,
        kind,
        datasetId: datasets.find((d) => d.id !== datasetId)?.id ?? "",
        left: first,
        right: "",
        how: "left",
      };
  }
}
export function pipelineColumns(
  source: readonly Column[],
  steps: Step[],
  resolve: (id: string) => readonly Column[],
) {
  let columns: Column[] = [...source];
  const inputs = steps.map((step) => {
    const input = columns;
    try {
      columns = stepColumns(columns, step, resolve);
    } catch {
      columns = [];
    } // Broken references stay editable; execution reports errors.
    return input;
  });
  return { inputs, columns };
}
export function moveStep(
  steps: Step[],
  index: number,
  direction: -1 | 1,
): Step[] {
  const target = index + direction;
  if (target < 0 || target >= steps.length) return steps;
  const next = [...steps];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
