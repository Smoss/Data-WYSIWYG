import {
  sqlDefinitionSchema,
  graphqlDefinitionSchema,
  mcpDefinitionSchema,
  queryRunSchema,
} from "./queries.js";
import { z } from "zod";
import type { Step, TableData } from "@data-wysiwyg/data";
import {
  validateDocument,
  type DashboardDocument,
  type DatasetQuery,
  type Widget,
} from "./index.js";

export interface DashboardRecord {
  id: string;
  name: string;
  version: 1;
  datasets: Array<
    { id: string; name: string } & (
      { kind: "source" } | { kind: "derived"; sourceId: string }
    )
  >;
}
type Content = Omit<Widget, "id" | "layout">;
type FilterType = "category-filter" | "range-filter";
export type ItemRecord = {
  dashboardId: string;
  id: string;
  position: number;
  layout: Widget["layout"];
} & (
  | { kind: "chart"; chartId: string }
  | { kind: "filter"; configuration: Content & { type: FilterType } }
);
export interface ChartRecord {
  dashboardId: string;
  id: string;
  configuration: Content & { type: Exclude<Widget["type"], FilterType> };
}
export interface TransformationRecord {
  dashboardId: string;
  datasetId: string;
  id: string;
  position: number;
  step: Step;
}
export interface DatasetSnapshotRecord {
  dashboardId: string;
  datasetId: string;
  data: TableData;
  /** The dataset-scoped identity of its ConnectorUsage record. */
  connectorUsageId?: string;
  lastRun?: DatasetQuery["lastRun"];
}
export type ConnectorUsageRecord = {
  dashboardId: string;
  datasetId: string;
} & (
  | Omit<Extract<DatasetQuery, { kind: "sql" }>, "lastRun">
  | Omit<Extract<DatasetQuery, { kind: "graphql" }>, "lastRun">
  | Omit<Extract<DatasetQuery, { kind: "mcp" }>, "lastRun">
);
export interface DashboardRecords {
  dashboard: DashboardRecord;
  items: ItemRecord[];
  charts: ChartRecord[];
  transformations: TransformationRecord[];
  snapshots: DatasetSnapshotRecord[];
  connectorUsages: ConnectorUsageRecord[];
}
/** Host storage: save atomically replaces one dashboard and all its children.
 * Last write wins; delete is idempotent. Returned values must be independent.
 */
export interface DashboardStore {
  list(): Promise<Array<Pick<DashboardRecord, "id" | "name">>>;
  load(id: string): Promise<DashboardRecords | null>;
  save(records: DashboardRecords): Promise<void>;
  delete(id: string): Promise<void>;
}
const id = z.string().min(1);
const owner = { dashboardId: id };
const position = z.number().int().nonnegative();
const configuration = z.object({ type: z.string() }).passthrough();
const recordsSchema = z.object({
  dashboard: z.object({
    id,
    name: z.string(),
    version: z.literal(1),
    datasets: z.array(
      z.discriminatedUnion("kind", [
        z.object({ id, name: z.string(), kind: z.literal("source") }),
        z.object({
          id,
          name: z.string(),
          kind: z.literal("derived"),
          sourceId: z.string(),
        }),
      ]),
    ),
  }),
  items: z.array(
    z.discriminatedUnion("kind", [
      z.object({
        ...owner,
        id,
        position,
        layout: z.object({
          x: z.number(),
          y: z.number(),
          w: z.number(),
          h: z.number(),
        }),
        kind: z.literal("chart"),
        chartId: id,
      }),
      z.object({
        ...owner,
        id,
        position,
        layout: z.object({
          x: z.number(),
          y: z.number(),
          w: z.number(),
          h: z.number(),
        }),
        kind: z.literal("filter"),
        configuration,
      }),
    ]),
  ),
  charts: z.array(z.object({ ...owner, id, configuration })),
  transformations: z.array(
    z.object({
      ...owner,
      datasetId: id,
      id: z.string(),
      position,
      step: z.object({ id: z.string() }).passthrough(),
    }),
  ),
  snapshots: z.array(
    z.object({
      ...owner,
      datasetId: id,
      data: z.object({
        columns: z.array(z.unknown()),
        values: z.record(z.string(), z.array(z.unknown())),
        rowIds: z.array(z.string()),
      }),
      connectorUsageId: id.optional(),
      lastRun: queryRunSchema.optional(),
    }),
  ),
  connectorUsages: z.array(
    z.union([
      sqlDefinitionSchema.extend({ ...owner, datasetId: id }),
      graphqlDefinitionSchema.extend({ ...owner, datasetId: id }),
      mcpDefinitionSchema.extend({ ...owner, datasetId: id }),
    ]),
  ),
});
function unique(values: (string | number)[], label: string) {
  if (new Set(values).size !== values.length)
    throw new Error(`Duplicate ${label}`);
}
function ordered<T extends { position: number }>(rows: T[]): T[] {
  const result = [...rows].sort((a, b) => a.position - b.position);
  if (result.some((row, i) => row.position !== i))
    throw new Error("Positions must be contiguous from zero");
  return result;
}
function queryDefinition(query: DatasetQuery) {
  const { lastRun: _lastRun, ...definition } = query;
  void _lastRun;
  return definition;
}
function usageDefinition(usage: ConnectorUsageRecord) {
  const {
    dashboardId: _dashboardId,
    datasetId: _datasetId,
    ...definition
  } = usage;
  void _dashboardId;
  void _datasetId;
  return definition;
}
function assemble(r: DashboardRecords): DashboardDocument {
  return {
    version: 1,
    datasets: r.dashboard.datasets.map((d) => {
      if (d.kind === "derived")
        return {
          ...d,
          steps: ordered(
            r.transformations.filter((t) => t.datasetId === d.id),
          ).map((t) => t.step),
        };
      const snapshot = r.snapshots.find((s) => s.datasetId === d.id);
      const usage = r.connectorUsages.find((u) => u.datasetId === d.id);
      return {
        ...d,
        data: snapshot?.data ?? { columns: [], values: {}, rowIds: [] },
        ...(usage
          ? {
              query: {
                ...usageDefinition(usage),
                ...(snapshot?.lastRun ? { lastRun: snapshot.lastRun } : {}),
              } as DatasetQuery,
            }
          : {}),
      };
    }),
    widgets: ordered(r.items).map((item) => ({
      ...(item.kind === "filter"
        ? item.configuration
        : r.charts.find((c) => c.id === item.chartId)!.configuration),
      id: item.id,
      layout: item.layout,
    })),
  };
}
/** Validates assembly integrity while retaining repairable execution errors. */
export function validateDashboardRecords(input: unknown): DashboardRecords {
  const r = recordsSchema.parse(input) as DashboardRecords;
  unique(
    r.dashboard.datasets.map((d) => d.id),
    "dataset IDs",
  );
  const datasets = new Map(r.dashboard.datasets.map((d) => [d.id, d]));
  for (const rows of [
    r.items,
    r.charts,
    r.transformations,
    r.snapshots,
    r.connectorUsages,
  ]) {
    if (rows.some((row) => row.dashboardId !== r.dashboard.id))
      throw new Error("Cross-dashboard record ownership");
  }
  unique(
    r.items.map((i) => i.id),
    "item IDs",
  );
  unique(
    r.charts.map((c) => c.id),
    "chart IDs",
  );
  unique(
    r.snapshots.map((s) => s.datasetId),
    "snapshot IDs",
  );
  unique(
    r.connectorUsages.map((u) => u.datasetId),
    "connector usage IDs",
  );
  unique(
    r.transformations.map((t) => JSON.stringify([t.datasetId, t.id])),
    "transformation IDs",
  );
  for (const t of r.transformations) {
    if (datasets.get(t.datasetId)?.kind !== "derived" || t.id !== t.step.id)
      throw new Error("Invalid transformation assembly reference");
  }
  const filter = (type: string) =>
    type === "category-filter" || type === "range-filter";
  for (const c of r.charts) {
    if (filter(c.configuration.type))
      throw new Error("Filter configuration belongs on Item");
    if (
      r.items.filter((i) => i.kind === "chart" && i.chartId === c.id).length !==
      1
    )
      throw new Error("Chart must belong to exactly one Item");
  }
  for (const i of r.items) {
    if (
      i.kind === "filter"
        ? !filter(i.configuration.type)
        : i.chartId !== i.id || !r.charts.some((c) => c.id === i.chartId)
    )
      throw new Error("Invalid Item content reference");
  }
  for (const row of [...r.snapshots, ...r.connectorUsages]) {
    if (datasets.get(row.datasetId)?.kind !== "source")
      throw new Error("Source record must reference a source dataset");
  }
  for (const s of r.snapshots) {
    const usage = r.connectorUsages.find((u) => u.datasetId === s.datasetId);
    if (
      s.connectorUsageId !== (usage ? usage.datasetId : undefined) ||
      (s.lastRun && (!usage || s.lastRun.kind !== usage.kind))
    )
      throw new Error("Invalid snapshot connector usage reference");
  }
  for (const d of r.dashboard.datasets) {
    if (
      d.kind === "source" &&
      !r.snapshots.some((s) => s.datasetId === d.id) &&
      !r.connectorUsages.some((u) => u.datasetId === d.id)
    )
      throw new Error("Source dataset is missing its snapshot");
  }
  const doc = validateDocument(assemble(r));
  // Canonicalize payloads through the existing document schema, including dates.
  const canonical = split(doc, r.dashboard);
  return {
    ...canonical,
    snapshots: canonical.snapshots.filter((s) =>
      r.snapshots.some((original) => original.datasetId === s.datasetId),
    ),
  };
}
function split(
  doc: DashboardDocument,
  identity: { id: string; name: string },
): DashboardRecords {
  const dashboardId = identity.id;
  const r: DashboardRecords = {
    dashboard: {
      id: dashboardId,
      name: identity.name,
      version: 1,
      datasets: [],
    },
    items: [],
    charts: [],
    transformations: [],
    snapshots: [],
    connectorUsages: [],
  };
  for (const d of doc.datasets) {
    r.dashboard.datasets.push(
      d.kind === "derived"
        ? { id: d.id, name: d.name, kind: d.kind, sourceId: d.sourceId }
        : { id: d.id, name: d.name, kind: d.kind },
    );
    if (d.kind === "derived") {
      d.steps.forEach((step, position) =>
        r.transformations.push({
          dashboardId,
          datasetId: d.id,
          id: step.id,
          position,
          step,
        }),
      );
    } else {
      r.snapshots.push({
        dashboardId,
        datasetId: d.id,
        data: d.data,
        ...(d.query
          ? {
              connectorUsageId: d.id,
              ...(d.query.lastRun ? { lastRun: d.query.lastRun } : {}),
            }
          : {}),
      });
      if (d.query)
        r.connectorUsages.push({
          dashboardId,
          datasetId: d.id,
          ...queryDefinition(d.query),
        });
    }
  }
  doc.widgets.forEach(({ id, layout, ...configuration }, position) => {
    const base = { dashboardId, id, layout, position };
    if (
      configuration.type === "category-filter" ||
      configuration.type === "range-filter"
    )
      r.items.push({
        ...base,
        kind: "filter",
        configuration: configuration as Extract<
          ItemRecord,
          { kind: "filter" }
        >["configuration"],
      });
    else {
      r.items.push({ ...base, kind: "chart", chartId: id });
      r.charts.push({
        dashboardId,
        id,
        configuration: configuration as ChartRecord["configuration"],
      });
    }
  });
  return r;
}
export function toDashboardRecords(
  document: DashboardDocument,
  identity: Pick<DashboardRecord, "id" | "name">,
): DashboardRecords {
  return validateDashboardRecords(split(validateDocument(document), identity));
}
export function fromDashboardRecords(
  records: DashboardRecords,
): DashboardDocument {
  return assemble(validateDashboardRecords(records));
}
export const serializeDashboardRecords = (records: DashboardRecords): string =>
  JSON.stringify(validateDashboardRecords(records));
export const deserializeDashboardRecords = (text: string): DashboardRecords =>
  validateDashboardRecords(JSON.parse(text));
