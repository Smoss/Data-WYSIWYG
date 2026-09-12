import { describe, it, expect } from "vitest";
import {
  DataFrame,
  binary,
  col,
  lit,
  importData,
  exportCSV,
  exportJSON,
} from "@data-wysiwyg/data";
const rows = [
  { team: "A", amount: 10 },
  { team: "B", amount: 20 },
  { team: "A", amount: null },
  { team: "A", amount: 30 },
];
describe("DataFrame", () => {
  it("filters, sorts and selects immutably with stable row IDs", () => {
    const f = DataFrame.fromRecords(rows),
      before = f.toJSON();
    expect(
      f
        .filter(binary(">", col("c1"), lit(10)))
        .sort("c1", true)
        .select(["c1"])
        .records(),
    ).toEqual([{ amount: 30 }, { amount: 20 }]);
    expect(f.toJSON()).toEqual(before);
    expect(f.sort("c0").toJSON().rowIds).toEqual(["r0", "r2", "r3", "r1"]);
    const copy = f.toJSON();
    copy.values.c1[0] = 999;
    expect(f.records()[0].amount).toBe(10);
  });
  it("groups nulls and implements aggregates", () => {
    const g = DataFrame.fromRecords(rows).group(
      ["c0"],
      [
        { id: "n", name: "rows", op: "count" },
        { id: "valid", name: "valid", op: "count", column: "c1" },
        { id: "s", name: "total", op: "sum", column: "c1" },
        { id: "m", name: "average", op: "mean", column: "c1" },
        { id: "min", name: "min", op: "min", column: "c1" },
        { id: "max", name: "max", op: "max", column: "c1" },
      ],
    );
    expect(g.records()).toEqual([
      {
        team: "A",
        rows: 3,
        valid: 2,
        total: 40,
        average: 20,
        min: 10,
        max: 30,
      },
      {
        team: "B",
        rows: 1,
        valid: 1,
        total: 20,
        average: 20,
        min: 20,
        max: 20,
      },
    ]);
  });
  it("preserves empty schemas and rejects missing references even on empty frames", () => {
    const f = DataFrame.fromRecords(rows).filter(lit(false));
    expect(f.length).toBe(0);
    expect(
      f
        .group(
          [],
          [
            { id: "n", name: "n", op: "count" },
            { id: "s", name: "s", op: "sum", column: "c1" },
          ],
        )
        .records(),
    ).toEqual([{ n: 0, s: null }]);
    expect(() => f.filter(binary("==", col("missing"), lit(1)))).toThrow(
      "Unknown column",
    );
  });
  it("joins duplicate keys, excludes null key matches and guards expansion", () => {
    const left = DataFrame.fromRecords([{ k: 1 }, { k: null }, { k: 2 }]);
    const right = DataFrame.fromRecords([
      { k: 1, v: "x" },
      { k: 1, v: "y" },
      { k: null, v: "z" },
    ]);
    expect(left.join(right, "c0", "c0", "left").records()).toEqual([
      { k: 1, "right.k": 1, v: "x" },
      { k: 1, "right.k": 1, v: "y" },
      { k: null, "right.k": null, v: null },
      { k: 2, "right.k": null, v: null },
    ]);
    expect(left.join(right, "c0", "c0").length).toBe(2);
    expect(() => left.join(right, "c0", "c0", "left", 2)).toThrow(
      "Output exceeds",
    );
  });
  it("evaluates safe arithmetic, strings, booleans and nulls", () => {
    const f = DataFrame.fromRecords(rows);
    expect(
      f
        .derive(
          { id: "d", name: "double", type: "number" },
          binary("*", col("c1"), lit(2)),
        )
        .records()
        .map((r) => r.double),
    ).toEqual([20, 40, null, 60]);
    expect(
      f
        .derive(
          { id: "d", name: "lower", type: "string" },
          { kind: "call", fn: "lower", args: [col("c0")] },
        )
        .records()[0].lower,
    ).toBe("a");
    expect(
      f.filter({ kind: "call", fn: "isNull", args: [col("c1")] }).length,
    ).toBe(1);
    expect(() =>
      f.derive(
        { id: "d", name: "bad", type: "number" },
        binary("+", col("c0"), lit(1)),
      ),
    ).toThrow();
  });
  it("validates conversion and uses UTC", () => {
    expect(() => importData('[{"a":{"nested":1}}]', "json")).toThrow("Nested");
    expect(() => importData('[{"a":"abc"}]', "json", { a: "number" })).toThrow(
      "Row 1, a",
    );
    expect(
      importData('[{"d":"2024-01-01T10:00:00"}]', "json", {
        d: "datetime",
      }).records(),
    ).toEqual([{ d: "2024-01-01T10:00:00.000Z" }]);
    expect(() =>
      DataFrame.fromRecords([{ a: 1 }]).edit("r0", "c0", "oops"),
    ).toThrow("Cannot convert");
  });
  it("imports and exports escaped CSV fields and flat JSON", () => {
    const text = 'name,value\r\n"a,b",2\r\n"multi\n""line""",3';
    const f = importData(text, "csv");
    expect(importData(exportCSV(f), "csv").records()).toEqual(f.records());
    expect(importData(exportJSON(f), "json").records()).toEqual(f.records());
    expect(() => importData("a,a\n1,2", "csv")).toThrow("unique");
    expect(() => importData("a,b\n1", "csv")).toThrow("fields");
    expect(() => importData('a\n"x', "csv")).toThrow("Unterminated");
    expect(() => importData("{}", "json")).toThrow("array");
  });
});
it("retains headers for an empty CSV and pages without leaking mutable storage", () => {
  const empty = importData("name,amount\n", "csv", { amount: "number" });
  expect(empty.length).toBe(0);
  expect(empty.columns.map((c) => c.name)).toEqual(["name", "amount"]);
  const f = DataFrame.fromRecords([{ n: 1 }, { n: 2 }, { n: 3 }]);
  const page = f.page(1, 1);
  expect(page.rowIds).toEqual(["r1"]);
  page.values.c0[0] = 99;
  expect(f.records()[1].n).toBe(2);
});
it("rejects impossible calendar dates", () => {
  expect(() =>
    importData('[{"date":"2024-02-31"}]', "json", { date: "datetime" }),
  ).toThrow("Invalid calendar date");
});
it("treats prototype-like field names as ordinary columns and missing cells as null", () => {
  const f = importData('[{"constructor":1,"toString":"a"},{}]', "json");
  expect(f.records()).toEqual([
    { constructor: 1, toString: "a" },
    { constructor: null, toString: null },
  ]);
});

it("infers transformation schemas using the dataframe output order and types", async () => {
  const { stepColumns } = await import("@data-wysiwyg/data");
  const frame = DataFrame.fromRecords([{ a: "A", b: 1 }]);
  const right = DataFrame.fromRecords([{ a: "A", b: 2 }]);
  const steps: import("@data-wysiwyg/data").Step[] = [
    { id: "select", kind: "select", columns: ["c1", "c0"] },
    {
      id: "derive",
      kind: "derive",
      column: { id: "c1", name: "Number", type: "number" },
      expression: lit(3),
    },
    {
      id: "group",
      kind: "group",
      keys: ["c1", "c0"],
      aggregates: [{ id: "min", name: "Minimum", op: "min", column: "c0" }],
    },
    {
      id: "join",
      kind: "join",
      datasetId: "right",
      left: "c0",
      right: "c0",
      how: "left",
    },
    { id: "filter", kind: "filter", expression: lit(true) },
    { id: "sort", kind: "sort", column: "c1", descending: true },
  ];
  const { applyStep } = await import("@data-wysiwyg/document");
  for (const step of steps)
    expect(stepColumns(frame.columns, step, () => right.columns)).toEqual(
      applyStep(frame, step, () => right).columns,
    );
  expect(
    stepColumns(frame.columns, steps[0], () => []).map((c) => c.id),
  ).toEqual(["c1", "c0"]);
  expect(() =>
    stepColumns(
      frame.columns,
      { id: "bad", kind: "select", columns: ["missing"] },
      () => [],
    ),
  ).toThrow("Unknown column");
});
