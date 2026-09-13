import { DataFrame } from "@data-wysiwyg/data";
import {
  createWidget,
  type DashboardDocument,
  type WidgetType,
} from "@data-wysiwyg/document";
export function persistenceDocument(): DashboardDocument {
  const types: WidgetType[] = [
    "bar",
    "line",
    "area",
    "scatter",
    "kpi",
    "table",
    "category-filter",
    "range-filter",
  ];
  return {
    version: 1,
    datasets: [
      {
        id: "source",
        name: "Source",
        kind: "source",
        data: DataFrame.fromRecords([
          { x: 1, y: 2, empty: null, active: true, label: "a" },
        ]).toJSON(),
      },
      {
        id: "query",
        name: "Query",
        kind: "source",
        data: DataFrame.fromRecords([{ total: 7 }]).toJSON(),
        query: {
          connectionId: "new-db",
          sql: "SELECT changed",
          lastRun: {
            connectionId: "old-db",
            sql: "SELECT original",
            completedAt: "2026-09-12T10:00:00.000Z",
          },
        },
      },
      {
        id: "unrun",
        name: "Unrun",
        kind: "source",
        data: { columns: [], values: {}, rowIds: [] },
        query: { connectionId: "", sql: "" },
      },
      {
        id: "pipeline",
        name: "Prepared",
        kind: "derived",
        sourceId: "source",
        steps: [
          {
            id: "join",
            kind: "join",
            datasetId: "query",
            left: "c0",
            right: "c0",
            how: "left",
          },
          { id: "sort", kind: "sort", column: "c0", descending: true },
        ],
      },
      {
        id: "empty",
        name: "Empty pipeline",
        kind: "derived",
        sourceId: "pipeline",
        steps: [],
      },
      {
        id: "broken",
        name: "Repair me",
        kind: "derived",
        sourceId: "missing",
        steps: [
          { id: "sort", kind: "sort", column: "missing", descending: false },
        ],
      },
    ],
    widgets: types.map((type, index) => ({
      ...createWidget(type, index === 0 ? "missing" : "pipeline"),
      id: `widget-${index}`,
      x: "c0",
      y: "c1",
      sample: 20,
      filter: { column: "c0", min: 1 },
      layout: { x: 0, y: index * 5, w: 6, h: 5 },
    })),
  };
}
