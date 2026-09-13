import {
  DEFAULT_MAX_ROWS,
  DataFrame,
  aggregateOps,
  binary,
  binaryOps,
  col,
  convert,
  dataTypes,
  functionNames,
  joinModes,
  lit,
  uid,
  type Cell,
  type Column,
  type Expression,
  type Step,
  type TableData,
} from "@data-wysiwyg/data";
import { z } from "zod";
import {
  CANVAS_COLUMNS,
  MAX_CHART_MARKS,
  MAX_FILTER_CATEGORIES,
  MIN_WIDGET_HEIGHT,
  MIN_WIDGET_WIDTH,
  TABLE_PREVIEW_ROWS,
  isFilterWidgetType,
  isValidLayout,
  widgetAggregations,
  widgetTypes,
  type WidgetAggregation,
  type WidgetType,
} from "./definitions.js";
export * from "./definitions.js";
export interface DatasetQuery {
  connectionId: string;
  sql: string;
  lastRun?: {
    connectionId: string;
    sql: string;
    completedAt: string;
  };
}
export type Dataset = { id: string; name: string } & (
  | { kind: "source"; data: TableData; query?: DatasetQuery }
  | { kind: "derived"; sourceId: string; steps: Step[] }
);
export interface Widget {
  id: string;
  type: WidgetType;
  title: string;
  datasetId: string;
  x?: string;
  y?: string;
  aggregate?: WidgetAggregation;
  color: string;
  legend: boolean;
  xLabel: string;
  yLabel: string;
  sample?: number;
  filter?: { column: string; value?: Cell; min?: number; max?: number };
  layout: { x: number; y: number; w: number; h: number };
}
export interface DashboardDocument {
  version: 1;
  datasets: Dataset[];
  widgets: Widget[];
}
export interface ExecutionOptions {
  maxRows?: number;
}
export const createDocument = (): DashboardDocument => ({
  version: 1,
  datasets: [],
  widgets: [],
});
export const createSource = (name: string, data: TableData): Dataset => ({
  id: uid(),
  name,
  kind: "source",
  data,
});
export const createWidget = (type: WidgetType, datasetId: string): Widget => ({
  id: uid(),
  type,
  title:
    type === "kpi"
      ? "Metric"
      : type === "table"
        ? "Data table"
        : isFilterWidgetType(type)
          ? "Filter"
          : "Untitled chart",
  datasetId,
  color: "#0d9488",
  legend: false,
  xLabel: "",
  yLabel: "",
  aggregate: "none",
  layout: { x: 0, y: 0, w: 6, h: 5 },
});
const cell = z.union([z.string(), z.number().finite(), z.boolean(), z.null()]);
const column = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(dataTypes),
});
const expression: z.ZodType<Expression> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("column"), column: z.string() }),
    z.object({ kind: z.literal("literal"), value: cell }),
    z.object({
      kind: z.literal("binary"),
      op: z.enum(binaryOps),
      left: expression,
      right: expression,
    }),
    z.object({
      kind: z.literal("call"),
      fn: z.enum(functionNames),
      args: z.array(expression).max(2),
    }),
  ]),
);
const step = z.discriminatedUnion("kind", [
  z.object({
    id: z.string(),
    kind: z.literal("select"),
    columns: z.array(z.string()),
  }),
  z.object({ id: z.string(), kind: z.literal("filter"), expression }),
  z.object({
    id: z.string(),
    kind: z.literal("sort"),
    column: z.string(),
    descending: z.boolean(),
  }),
  z.object({ id: z.string(), kind: z.literal("derive"), column, expression }),
  z.object({
    id: z.string(),
    kind: z.literal("group"),
    keys: z.array(z.string()),
    aggregates: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        op: z.enum(aggregateOps),
        column: z.string().optional(),
      }),
    ),
  }),
  z.object({
    id: z.string(),
    kind: z.literal("join"),
    datasetId: z.string(),
    left: z.string(),
    right: z.string(),
    how: z.enum(joinModes),
  }),
]);
const table = z.object({
  columns: z.array(column),
  values: z.record(z.string(), z.array(cell)),
  rowIds: z.array(z.string()),
});
const dataset = z.discriminatedUnion("kind", [
  z.object({
    id: z.string().min(1),
    name: z.string(),
    kind: z.literal("source"),
    data: table,
    query: z
      .object({
        connectionId: z.string(),
        sql: z.string(),
        lastRun: z
          .object({
            connectionId: z.string().min(1),
            sql: z.string().min(1),
            completedAt: z.string().datetime(),
          })
          .optional(),
      })
      .optional(),
  }),
  z.object({
    id: z.string().min(1),
    name: z.string(),
    kind: z.literal("derived"),
    sourceId: z.string(),
    steps: z.array(step),
  }),
]);
const widget = z.object({
  id: z.string().min(1),
  type: z.enum(widgetTypes),
  title: z.string(),
  datasetId: z.string(),
  x: z.string().optional(),
  y: z.string().optional(),
  aggregate: z.enum(widgetAggregations).optional(),
  color: z.string(),
  legend: z.boolean(),
  xLabel: z.string(),
  yLabel: z.string(),
  sample: z.number().int().min(1).max(MAX_CHART_MARKS).optional(),
  filter: z
    .object({
      column: z.string(),
      value: cell.optional(),
      min: z.number().finite().optional(),
      max: z.number().finite().optional(),
    })
    .optional(),
  layout: z
    .object({
      x: z
        .number()
        .int()
        .min(0)
        .max(CANVAS_COLUMNS - 1),
      y: z.number().int().min(0),
      w: z.number().int().min(MIN_WIDGET_WIDTH).max(CANVAS_COLUMNS),
      h: z.number().int().min(MIN_WIDGET_HEIGHT),
    })
    .refine(isValidLayout, "Widget exceeds canvas width"),
});
const schema = z.object({
  version: z.literal(1),
  datasets: z.array(dataset),
  widgets: z.array(widget),
});
export function validateDocument(input: unknown): DashboardDocument {
  const doc = schema.parse(input) as DashboardDocument;
  for (const [label, items] of [
    ["dataset", doc.datasets],
    ["widget", doc.widgets],
  ] as const)
    if (new Set(items.map((i) => i.id)).size !== items.length)
      throw new Error(`Duplicate ${label} IDs`);
  for (const ds of doc.datasets) {
    if (ds.kind === "source") ds.data = new DataFrame(ds.data).toJSON();
    else if (new Set(ds.steps.map((s) => s.id)).size !== ds.steps.length)
      throw new Error(`Duplicate step IDs in ${ds.name}`);
  }
  return doc;
}
export const serializeDocument = (doc: DashboardDocument): string =>
  JSON.stringify(validateDocument(doc));
export const deserializeDocument = (text: string): DashboardDocument =>
  validateDocument(JSON.parse(text));
export function applyStep(
  frame: DataFrame,
  step: Step,
  resolve: (id: string) => DataFrame,
  options: ExecutionOptions = {},
): DataFrame {
  const max = options.maxRows ?? DEFAULT_MAX_ROWS;
  switch (step.kind) {
    case "select":
      return frame.select(step.columns);
    case "filter":
      return frame.filter(step.expression);
    case "sort":
      return frame.sort(step.column, step.descending);
    case "derive":
      return frame.derive(step.column, step.expression);
    case "group":
      return frame.group(step.keys, step.aggregates, max);
    case "join":
      return frame.join(
        resolve(step.datasetId),
        step.left,
        step.right,
        step.how,
        max,
        step.id,
      );
  }
}
export function executeDocument(
  doc: DashboardDocument,
  options: ExecutionOptions = {},
): { frames: Map<string, DataFrame>; errors: Record<string, string> } {
  const frames = new Map<string, DataFrame>(),
    errors: Record<string, string> = Object.create(null),
    visiting = new Set<string>();
  const resolve = (id: string): DataFrame => {
    if (frames.has(id)) return frames.get(id)!;
    if (visiting.has(id)) throw new Error("Dataset dependency cycle detected");
    const ds = doc.datasets.find((d) => d.id === id);
    if (!ds) throw new Error(`Unknown dataset: ${id}`);
    visiting.add(id);
    try {
      let f: DataFrame;
      if (ds.kind === "source") f = new DataFrame(ds.data);
      else {
        f = resolve(ds.sourceId);
        for (let i = 0; i < ds.steps.length; i++) {
          try {
            f = applyStep(f, ds.steps[i], resolve, options);
          } catch (e) {
            throw new Error(
              `Step ${i + 1} (${ds.steps[i].kind}): ${(e as Error).message}`,
              { cause: e },
            );
          }
        }
      }
      if (f.length > (options.maxRows ?? DEFAULT_MAX_ROWS))
        throw new Error(
          `Output exceeds ${options.maxRows ?? DEFAULT_MAX_ROWS} rows`,
        );
      frames.set(id, f);
      return f;
    } finally {
      visiting.delete(id);
    }
  };
  for (const ds of doc.datasets)
    try {
      resolve(ds.id);
    } catch (e) {
      errors[ds.id] = (e as Error).message;
    }
  return { frames, errors };
}
export function filteredFrame(
  frame: DataFrame,
  datasetId: string,
  widgets: Widget[],
): DataFrame {
  let result = frame;
  for (const w of widgets.filter(
    (w) => w.datasetId === datasetId && isFilterWidgetType(w.type) && w.filter,
  )) {
    const f = w.filter!;
    if (!frame.columns.some((c) => c.id === f.column))
      throw new Error(`Filter ${w.title}: unknown column ${f.column}`);
    if (w.type === "category-filter" && f.value !== undefined)
      result = result.filter(
        f.value === null
          ? { kind: "call", fn: "isNull", args: [col(f.column)] }
          : binary("==", col(f.column), lit(f.value)),
      );
    if (w.type === "range-filter") {
      if (f.min !== undefined)
        result = result.filter(binary(">=", col(f.column), lit(f.min)));
      if (f.max !== undefined)
        result = result.filter(binary("<=", col(f.column), lit(f.max)));
    }
  }
  return result;
}
export interface WidgetResult {
  rows: Record<string, Cell>[];
  columns: Column[];
  total: number;
  sampled: boolean;
  error?: string;
}
function evaluateFilter(frame: DataFrame, w: Widget): WidgetResult {
  const c = frame.columns.find((c) => c.id === w.filter?.column);
  if (!c) throw new Error("Choose a filter column");
  if (w.type === "range-filter" && c.type !== "number")
    throw new Error("Range filters require a numeric column");
  if (w.type === "range-filter")
    return { rows: [], columns: [c], total: frame.length, sampled: false };
  const d = frame.select([c.id]).group([c.id], []);
  if (d.length > MAX_FILTER_CATEGORIES)
    throw new Error(
      `Filter has more than ${MAX_FILTER_CATEGORIES.toLocaleString("en-US")} categories. Choose another column.`,
    );
  const data = d.toJSON();
  return {
    rows: data.rowIds.map((_, i) => ({ value: data.values[c.id][i] })),
    columns: [c],
    total: d.length,
    sampled: false,
  };
}
function allocateMeasure(columns: readonly Column[]): {
  id: string;
  name: string;
} {
  let id = "__measure";
  for (let suffix = 2; columns.some((column) => column.id === id); suffix++)
    id = `__measure:${suffix}`;
  let name = "Value";
  for (let suffix = 2; columns.some((column) => column.name === name); suffix++)
    name = `Value ${suffix}`;
  return { id, name };
}
function prepareMeasure(
  input: DataFrame,
  w: Widget,
): { data: DataFrame; measure: string | undefined } {
  let data = input;
  let measure = w.y;
  if (w.type !== "table") {
    if (w.type !== "kpi" && !w.x) throw new Error("Choose an X field");
    if (w.aggregate && w.aggregate !== "none") {
      // Identity and display name are independent; neither reserves a source
      // column name or ID. Keep the allocated ID as the result binding.
      const binding = allocateMeasure(data.columns);
      measure = binding.id;
      const label = binding.name;
      data = data.group(w.type === "kpi" ? [] : [w.x!], [
        {
          id: measure,
          name: label,
          op: w.aggregate,
          column: w.aggregate === "count" ? undefined : w.y,
        },
      ]);
    } else if (!w.y) throw new Error("Choose a Y field");
    if (w.type === "kpi" && (!w.aggregate || w.aggregate === "none"))
      throw new Error("Choose an aggregation for the metric");
  }
  return { data, measure };
}
function sampleChart(input: DataFrame, w: Widget) {
  let data = input;
  const total = data.length;
  let sampled = false;
  if (total > MAX_CHART_MARKS && w.type !== "table") {
    if (!w.sample)
      throw new Error(
        `${total.toLocaleString()} marks exceed the ${MAX_CHART_MARKS.toLocaleString("en-US")} limit. Aggregate or enable sampling.`,
      );
    data = data.sample(Math.min(MAX_CHART_MARKS, w.sample));
    sampled = true;
  }
  return { data, total, sampled };
}
function validateBindings(
  data: DataFrame,
  w: Widget,
  measure: string | undefined,
): void {
  if (w.type !== "table") {
    if (!data.columns.some((c) => c.id === measure))
      throw new Error("Unknown Y field");
    if (w.type !== "kpi" && !data.columns.some((c) => c.id === w.x))
      throw new Error("Unknown X field");
    if (data.columns.find((c) => c.id === measure)?.type !== "number")
      throw new Error("Chart values must be numeric");
    if (
      w.type === "scatter" &&
      data.columns.find((c) => c.id === w.x)?.type !== "number"
    )
      throw new Error("Scatter X field must be numeric");
  }
}
function evaluateTable(data: DataFrame): WidgetResult {
  const page = data.page(0, TABLE_PREVIEW_ROWS);
  const rows = page.rowIds.map((_, i) =>
    Object.fromEntries(page.columns.map((c) => [c.id, page.values[c.id][i]])),
  );
  return {
    rows,
    columns: [...data.columns],
    total: data.length,
    sampled: false,
  };
}
function evaluateChart(frame: DataFrame, w: Widget): WidgetResult {
  const prepared = prepareMeasure(frame, w);
  const { data, total, sampled } = sampleChart(prepared.data, w);
  const { measure } = prepared;
  validateBindings(data, w, measure);
  const d = data.toJSON();
  const rows = d.rowIds.map((_, i) => ({
    x: w.x ? (d.values[w.x]?.[i] ?? null) : null,
    y: measure ? d.values[measure][i] : null,
  }));
  return { rows, columns: [...data.columns], total, sampled };
}
export function widgetError(error: string): WidgetResult {
  return { rows: [], columns: [], total: 0, sampled: false, error };
}
export function evaluateWidget(
  frame: DataFrame,
  w: Widget,
  widgets: Widget[],
): WidgetResult {
  try {
    if (isFilterWidgetType(w.type)) return evaluateFilter(frame, w);
    const data = filteredFrame(frame, w.datasetId, widgets);
    return w.type === "table" ? evaluateTable(data) : evaluateChart(data, w);
  } catch (error) {
    return widgetError((error as Error).message);
  }
}

/** Copy only the edited column; safe for controlled state and history snapshots. */
export function editSourceCell(
  doc: DashboardDocument,
  datasetId: string,
  rowId: string,
  columnId: string,
  value: unknown,
): DashboardDocument {
  const ds = doc.datasets.find((d) => d.id === datasetId);
  if (!ds || ds.kind !== "source")
    throw new Error("Only source datasets can be edited");
  if (ds.query) throw new Error("Query results are read only");
  const column = ds.data.columns.find((c) => c.id === columnId),
    index = ds.data.rowIds.indexOf(rowId);
  if (!column) throw new Error(`Unknown column: ${columnId}`);
  if (index < 0) throw new Error(`Unknown row: ${rowId}`);
  const values = [...ds.data.values[columnId]];
  values[index] = convert(value, column.type);
  const data = {
    ...ds.data,
    values: { ...ds.data.values, [columnId]: values },
  };
  return {
    ...doc,
    datasets: doc.datasets.map((d) =>
      d.id === datasetId ? { ...ds, data } : d,
    ),
  };
}

export * from "./persistence.js";
