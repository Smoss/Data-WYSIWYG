import { it, expect } from "vitest";
import { DataFrame } from "@data-wysiwyg/data";
import {
  createDocument,
  createSource,
  createWidget,
  serializeDocument,
  deserializeDocument,
  executeDocument,
  evaluateWidget,
  type DashboardDocument,
} from "@data-wysiwyg/document";
it("round trips and rejects invalid document shapes", () => {
  const doc = createDocument();
  doc.datasets.push(
    createSource("test", DataFrame.fromRecords([{ x: 1 }]).toJSON()),
  );
  expect(deserializeDocument(serializeDocument(doc))).toEqual(doc);
  expect(() => deserializeDocument('{"version":2}')).toThrow();
  expect(() =>
    serializeDocument({ ...doc, datasets: [...doc.datasets, ...doc.datasets] }),
  ).toThrow("Duplicate");
});
it("reports cycles and broken steps without discarding valid datasets", () => {
  const ds = createSource("source", DataFrame.fromRecords([{ x: 1 }]).toJSON());
  const doc: DashboardDocument = {
    version: 1,
    widgets: [],
    datasets: [
      ds,
      { id: "a", name: "A", kind: "derived", sourceId: "b", steps: [] },
      { id: "b", name: "B", kind: "derived", sourceId: "a", steps: [] },
      {
        id: "bad",
        name: "Bad",
        kind: "derived",
        sourceId: ds.id,
        steps: [
          { id: "1", kind: "sort", column: "missing", descending: false },
        ],
      },
    ],
  };
  const result = executeDocument(doc);
  expect(result.frames.get(ds.id)?.length).toBe(1);
  expect(result.errors.a).toMatch(/cycle/);
  expect(result.errors.bad).toContain("Step 1");
});
it("applies shared filters before chart aggregation and preserves input data", () => {
  const f = DataFrame.fromRecords([
    { region: "A", v: 10 },
    { region: "A", v: 20 },
    { region: "B", v: 100 },
  ]);
  const chart = {
    ...createWidget("kpi", "d"),
    aggregate: "sum" as const,
    y: "c1",
  };
  const filter = {
    ...createWidget("category-filter", "d"),
    filter: { column: "c0", value: "A" },
  };
  expect(evaluateWidget(f, chart, [chart, filter]).rows).toEqual([
    { x: null, y: 30 },
  ]);
  expect(f.length).toBe(3);
});
it("requires explicit sampling when charts exceed the mark limit", () => {
  const f = DataFrame.fromRecords(
    Array.from({ length: 5001 }, (_, i) => ({ x: i, y: i })),
  );
  const w = { ...createWidget("line", "d"), x: "c0", y: "c1" };
  expect(evaluateWidget(f, w, []).error).toContain("5,000");
  const result = evaluateWidget(f, { ...w, sample: 5000 }, []);
  expect(result.rows.length).toBe(5000);
  expect(result.sampled).toBe(true);
});
it("range filters support high-cardinality numeric columns", () => {
  const f = DataFrame.fromRecords(
    Array.from({ length: 6000 }, (_, i) => ({ x: i })),
  );
  const w = {
    ...createWidget("range-filter", "d"),
    filter: { column: "c0", min: 20, max: 50 },
  };
  expect(evaluateWidget(f, w, [w]).error).toBeUndefined();
});
it("normalizes imported datetime cells into UTC without mutating input", () => {
  const source = createSource("Dates", {
    columns: [{ id: "d", name: "Date", type: "datetime" }],
    values: { d: ["2024-01-01T10:00:00+02:00"] },
    rowIds: ["1"],
  });
  const document = { version: 1 as const, datasets: [source], widgets: [] };
  const restored = deserializeDocument(serializeDocument(document));
  expect(
    restored.datasets[0].kind === "source" &&
      restored.datasets[0].data.values.d[0],
  ).toBe("2024-01-01T08:00:00.000Z");
  expect(source.kind === "source" && source.data.values.d[0]).toBe(
    "2024-01-01T10:00:00+02:00",
  );
});

it("keeps aggregate identity independent of labels and source IDs", () => {
  const frame = new DataFrame({
    columns: [
      { id: "__measure", name: "Value", type: "string" },
      { id: "__measure:2", name: "Value 2", type: "number" },
    ],
    values: { __measure: ["A", "A", "B"], "__measure:2": [2, 3, 7] },
    rowIds: ["a", "b", "c"],
  });
  const widget = {
    ...createWidget("bar", "d"),
    x: "__measure",
    y: "__measure:2",
    aggregate: "sum" as const,
  };
  const before = frame.toJSON();
  const result = evaluateWidget(frame, widget, []);
  expect(result.error).toBeUndefined();
  expect(result.rows).toEqual([
    { x: "A", y: 5 },
    { x: "B", y: 7 },
  ]);
  const measure = result.columns.find((c) => c.id !== widget.x)!;
  expect(measure.id).not.toBe(widget.x);
  expect(measure.name).not.toBe("Value");
  expect(evaluateWidget(frame, widget, []).columns).toEqual(result.columns);
  const renamed = new DataFrame({
    ...before,
    columns: before.columns.map((c) => ({
      ...c,
      name: c.id === widget.x ? "Category" : "Amount",
    })),
  });
  const next = evaluateWidget(renamed, widget, []);
  expect(next.rows).toEqual(result.rows);
  expect(next.columns.find((c) => c.id !== widget.x)?.id).toBe(measure.id);
  expect(next.columns.find((c) => c.id !== widget.x)?.name).toBe("Value");
  expect(frame.toJSON()).toEqual(before);
});

it("keeps table column IDs and preview limits independent of display names", () => {
  const frame = DataFrame.fromRecords(
    Array.from({ length: 201 }, (_, i) => ({ Display: i })),
  );
  const result = evaluateWidget(frame, createWidget("table", "d"), []);
  expect(result.rows).toHaveLength(200);
  expect(result.rows[0]).toEqual({ c0: 0 });
  expect(result.total).toBe(201);
});
it("retains all category options despite active dashboard filters", () => {
  const frame = DataFrame.fromRecords([{ category: "A" }, { category: "B" }]);
  const widget = {
    ...createWidget("category-filter", "d"),
    filter: { column: "c0", value: "A" },
  };
  expect(evaluateWidget(frame, widget, [widget]).rows).toEqual([
    { value: "A" },
    { value: "B" },
  ]);
});
it("accepts exactly the chart mark limit without sampling", () => {
  const frame = DataFrame.fromRecords(
    Array.from({ length: 5000 }, (_, i) => ({ x: i, y: i })),
  );
  const result = evaluateWidget(
    frame,
    { ...createWidget("line", "d"), x: "c0", y: "c1" },
    [],
  );
  expect(result.error).toBeUndefined();
  expect(result.sampled).toBe(false);
  expect(result.rows).toHaveLength(5000);
});
