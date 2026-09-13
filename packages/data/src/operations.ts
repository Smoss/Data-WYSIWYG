import type { Aggregate, Cell } from "./index.js";
export function compareRows(
  left: Cell,
  right: Cell,
  leftIndex: number,
  rightIndex: number,
  descending: boolean,
): number {
  if (left === null) return right === null ? leftIndex - rightIndex : 1;
  if (right === null) return -1;
  const comparison = left < right ? -1 : left > right ? 1 : 0;
  return comparison * (descending ? -1 : 1) || leftIndex - rightIndex;
}
export function calculateAggregate(
  aggregate: Aggregate,
  values: Cell[],
  rowCount: number,
): Cell {
  if (aggregate.op === "count")
    return aggregate.column ? values.length : rowCount;
  if (!values.length) return null;
  switch (aggregate.op) {
    case "sum":
      return values.reduce<number>((sum, value) => sum + Number(value), 0);
    case "mean":
      return (
        values.reduce<number>((sum, value) => sum + Number(value), 0) /
        values.length
      );
    case "min":
      return values.reduce((result, value) =>
        value! < result! ? value : result,
      );
    case "max":
      return values.reduce((result, value) =>
        value! > result! ? value : result,
      );
  }
}
