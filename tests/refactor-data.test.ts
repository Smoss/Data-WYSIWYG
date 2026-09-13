import { it, expect } from "vitest";
import {
  DataFrame,
  binary,
  lit,
  importData,
  parseCSV,
  type Expression,
  type Cell,
  type BinaryOp,
} from "@data-wysiwyg/data";
const evaluate = (
  expression: Expression,
  type: "number" | "string" | "boolean" = "number",
) =>
  DataFrame.fromRecords([{ seed: 1 }])
    .derive({ id: "result", name: "result", type }, expression)
    .records()[0].result;
it.each<[BinaryOp, Cell, Cell, Cell]>([
  ["+", 6, 2, 8],
  ["-", 6, 2, 4],
  ["*", 6, 2, 12],
  ["/", 6, 2, 3],
  ["/", 6, 0, null],
  ["==", 1, "1", false],
  ["!=", 1, "1", true],
  [">", 2, 1, true],
  [">=", 2, 2, true],
  ["<", 1, 2, true],
  ["<=", 2, 2, true],
  ["and", true, false, false],
  ["or", false, true, true],
  ["and", false, null, null],
  ["==", null, null, null],
])("preserves %s evaluation for %s and %s", (op, left, right, expected) => {
  expect(
    evaluate(
      binary(op, lit(left), lit(right)),
      typeof expected === "boolean" ? "boolean" : "number",
    ),
  ).toBe(expected);
});
it.each<[Extract<Expression, { kind: "call" }>["fn"], Cell[], Cell]>([
  ["lower", ["Ab"], "ab"],
  ["upper", ["Ab"], "AB"],
  ["length", ["Ab"], 2],
  ["contains", ["a2", 2], true],
  ["not", [false], true],
  ["isNull", [null], true],
  ["lower", [null], null],
])("preserves function %s", (fn, args, expected) => {
  expect(
    evaluate(
      { kind: "call", fn, args: args.map(lit) },
      expected === null
        ? "string"
        : (typeof expected as "string" | "number" | "boolean"),
    ),
  ).toBe(expected);
});
it("preserves argument/type errors and eager boolean operands", () => {
  expect(() =>
    evaluate({ kind: "call", fn: "contains", args: [lit("a")] }),
  ).toThrow("contains needs 2 arguments");
  expect(() => evaluate(binary(">", lit(1), lit("a")))).toThrow(
    "matching types",
  );
  expect(() => evaluate(binary("+", lit("a"), lit("b")))).toThrow(
    "Arithmetic requires numbers",
  );
  expect(() =>
    evaluate(
      binary("and", lit(false), { kind: "call", fn: "not", args: [lit(1)] }),
    ),
  ).toThrow("not requires a boolean");
});
it.each([
  ["", []],
  [" \n", []],
  ["\uFEFFa,b\r\n1,", [{ a: "1", b: "" }]],
  ['a\n"x""y\nq"', [{ a: 'x"y\nq' }]],
  ["a\r1\r", [{ a: "1" }]],
  ['a\n""', [{ a: "" }]],
])("preserves CSV records for %j", (text, records) =>
  expect(parseCSV(text as string)).toEqual(records),
);
it.each([
  ['a\nx"y', "Invalid CSV quote"],
  ['a\n"x"y', "Unexpected text after quoted CSV field"],
  ['a\n"x', "Unterminated CSV quote"],
  ["a,a\n1,2", "CSV headers must be nonempty and unique"],
  ["a, \n1,2", "CSV headers must be nonempty and unique"],
  ["a,b\n1", "CSV row 2 has 1 fields; expected 2"],
])("preserves CSV error for %j", (text, error) =>
  expect(() => parseCSV(text)).toThrow(error),
);
it("retains header-only schemas and stable null-last sorting in both directions", () => {
  expect(importData("a,b\r\n", "csv").columns.map((c) => c.name)).toEqual([
    "a",
    "b",
  ]);
  const frame = DataFrame.fromRecords([
    { v: 2 },
    { v: null },
    { v: 1 },
    { v: 2 },
    { v: null },
  ]);
  expect(frame.sort("c0").toJSON().rowIds).toEqual([
    "r2",
    "r0",
    "r3",
    "r1",
    "r4",
  ]);
  expect(frame.sort("c0", true).toJSON().rowIds).toEqual([
    "r0",
    "r3",
    "r2",
    "r1",
    "r4",
  ]);
});

it("preserves aggregate types, null handling and empty global groups", () => {
  const frame = DataFrame.fromRecords([
    { label: "b", value: 1 },
    { label: "a", value: null },
  ]);
  const aggregates = [
    { id: "rows", name: "rows", op: "count" as const },
    { id: "present", name: "present", op: "count" as const, column: "c1" },
    { id: "min", name: "min", op: "min" as const, column: "c0" },
    { id: "max", name: "max", op: "max" as const, column: "c0" },
    { id: "mean", name: "mean", op: "mean" as const, column: "c1" },
  ];
  const result = frame.group([], aggregates);
  expect(result.records()).toEqual([
    { rows: 2, present: 1, min: "a", max: "b", mean: 1 },
  ]);
  expect(result.columns.map((column) => column.type)).toEqual([
    "number",
    "number",
    "string",
    "string",
    "number",
  ]);
  expect(frame.filter(lit(false)).group([], aggregates).records()).toEqual([
    { rows: 0, present: 0, min: null, max: null, mean: null },
  ]);
});
