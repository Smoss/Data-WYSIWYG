import { expect, it } from "vitest";
import {
  deserializeDashboardRecords,
  fromDashboardRecords,
  serializeDashboardRecords,
  toDashboardRecords,
  validateDashboardRecords,
} from "@data-wysiwyg/document";
import { persistenceDocument } from "./fixtures/persistence";
const records = () =>
  toDashboardRecords(persistenceDocument(), {
    id: "dashboard",
    name: "Dashboard",
  });
it("round trips all widgets, pipelines, stable IDs and repairable dependencies independently", () => {
  const doc = persistenceDocument();
  const r = toDashboardRecords(doc, { id: "dashboard", name: "Dashboard" });
  expect(r.charts).toHaveLength(6);
  expect(r.items.filter((i) => i.kind === "filter")).toHaveLength(2);
  expect(r.transformations).toHaveLength(3);
  expect(
    fromDashboardRecords(
      deserializeDashboardRecords(serializeDashboardRecords(r)),
    ),
  ).toEqual(doc);
  r.snapshots[0].data.values.c0[0] = 999;
  expect(
    doc.datasets[0].kind === "source" && doc.datasets[0].data.values.c0[0],
  ).toBe(1);
});
it("reconstructs row order rather than trusting database query ordering", () => {
  const r = records();
  r.items.reverse();
  r.transformations.reverse();
  r.snapshots.reverse();
  r.charts.reverse();
  expect(fromDashboardRecords(r)).toEqual(fromDashboardRecords(records()));
});
it("keeps edited query definitions separate from snapshot provenance", () => {
  const r = records();
  expect(r.connectorUsages.find((u) => u.datasetId === "query")).toMatchObject({
    kind: "sql",
    sql: "SELECT changed",
  });
  expect(
    r.snapshots.find((s) => s.datasetId === "query")?.lastRun,
  ).toMatchObject({
    kind: "sql",
    sql: "SELECT original",
  });
  r.snapshots = r.snapshots.filter((s) => s.datasetId !== "unrun");
  const d = fromDashboardRecords(r).datasets.find((d) => d.id === "unrun");
  expect(d).toMatchObject({
    data: { columns: [], values: {}, rowIds: [] },
    query: { kind: "sql", connectionId: "", sql: "" },
  });
  expect(
    validateDashboardRecords(r).snapshots.some((s) => s.datasetId === "unrun"),
  ).toBe(false);
});

it.each(["definition", "lastRun"] as const)(
  "rejects SQL records without an explicit kind on the %s",
  (part) => {
    const r = records();
    const target =
      part === "definition"
        ? r.connectorUsages.find((u) => u.datasetId === "query")!
        : r.snapshots.find((s) => s.datasetId === "query")!.lastRun!;
    Reflect.deleteProperty(target, "kind");
    expect(() => fromDashboardRecords(r)).toThrow();
  },
);
it("preserves successful empty results and canonical dates", () => {
  const r = records();
  const s = r.snapshots.find((s) => s.datasetId === "query")!;
  s.data = {
    columns: [{ id: "time", name: "Time", type: "datetime" }],
    values: { time: [] },
    rowIds: [],
  };
  expect(fromDashboardRecords(r).datasets[1]).toMatchObject({
    data: s.data,
    query: { lastRun: s.lastRun },
  });
  s.data.values.time = ["2026-09-12T12:00:00+02:00"];
  s.data.rowIds = ["r"];
  expect(validateDashboardRecords(r).snapshots[1].data.values.time[0]).toBe(
    "2026-09-12T10:00:00.000Z",
  );
});
it.each([
  [
    "ownership",
    (r: ReturnType<typeof records>) => {
      r.items[0].dashboardId = "other";
    },
  ],
  [
    "duplicate",
    (r: ReturnType<typeof records>) => {
      r.snapshots.push(r.snapshots[0]);
    },
  ],
  [
    "missing chart",
    (r: ReturnType<typeof records>) => {
      r.charts.pop();
    },
  ],
  [
    "orphan chart",
    (r: ReturnType<typeof records>) => {
      r.items = r.items.filter((i) => i.id !== "widget-0");
    },
  ],
  [
    "step identity",
    (r: ReturnType<typeof records>) => {
      r.transformations[0].id = "wrong";
    },
  ],
  [
    "position",
    (r: ReturnType<typeof records>) => {
      r.transformations[0].position = 5;
    },
  ],
  [
    "usage reference",
    (r: ReturnType<typeof records>) => {
      r.snapshots[1].connectorUsageId = "missing";
    },
  ],
  [
    "source ownership",
    (r: ReturnType<typeof records>) => {
      r.connectorUsages[0].datasetId = "pipeline";
    },
  ],
  [
    "missing snapshot",
    (r: ReturnType<typeof records>) => {
      r.snapshots.shift();
    },
  ],
  [
    "invalid payload",
    (r: ReturnType<typeof records>) => {
      r.charts[0].configuration.color = 5 as unknown as string;
    },
  ],
])("rejects invalid storage structure: %s", (_, mutate) => {
  const r = records();
  mutate(r);
  expect(() => validateDashboardRecords(r)).toThrow();
});
