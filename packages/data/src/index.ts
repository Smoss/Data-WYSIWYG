import { convert } from "./conversion.js";
import { parseCSVTable } from "./csv.js";
import {
  aggregateDefinitions,
  dataTypes,
  DEFAULT_MAX_ROWS,
  type AggregateOp,
  type BinaryOp,
  type DataType,
  type FunctionName,
  type ImportFormat,
  type JoinMode,
} from "./definitions.js";
import { evaluate } from "./expression.js";
import { calculateAggregate, compareRows } from "./operations.js";
export { convert } from "./conversion.js";
export { parseCSV } from "./csv.js";
export * from "./definitions.js";
export type Cell = string | number | boolean | null;
export interface Column {
  id: string;
  name: string;
  type: DataType;
}
export interface TableData {
  columns: Column[];
  values: Record<string, Cell[]>;
  rowIds: string[];
}
/** Host-owned database access. Return a complete result or reject; never truncate. */
export interface Connector {
  query(sql: string): Promise<TableData>;
  discoverSchema(): Promise<DatabaseSchema>;
}
/** JSON values crossing the host/guest boundary. */
export type JSONValue =
  null | boolean | number | string | JSONValue[] | { [key: string]: JSONValue };
export interface GraphQLRequest {
  query: string;
  variables: Record<string, JSONValue>;
  operationName?: string;
}
export interface GraphQLResponse {
  data?: { [key: string]: JSONValue } | null;
  errors?: Array<{ message: string; [key: string]: JSONValue }>;
  extensions?: { [key: string]: JSONValue };
}
/** Host owns authentication, transport, pagination and request limits. */
export interface GraphQLConnector {
  execute(request: GraphQLRequest): Promise<GraphQLResponse>;
}
/** Host-owned MCP tool execution. Host owns transport, auth and tool access. */
export interface MCPRequest {
  name: string;
  arguments: Record<string, JSONValue>;
}
/** Full JSON tool result, including structuredContent and content blocks. */
export interface MCPResponse {
  content: Array<{ type: string; [key: string]: JSONValue }>;
  structuredContent?: JSONValue;
  isError?: boolean;
  [key: string]: JSONValue | undefined;
}
export interface MCPConnector {
  execute(request: MCPRequest): Promise<MCPResponse>;
}
export interface DatabaseSchema {
  tables: DatabaseTable[];
}
export interface DatabaseTable {
  name: string;
  schema?: string;
  catalog?: string;
  kind: "table" | "view";
  description?: string;
  columns: DatabaseColumn[];
}
/** IDs identify logical fields and must remain stable across discovery calls. */
export interface DatabaseColumn extends Column {
  nullable: boolean;
  nativeType?: string;
  description?: string;
}
export type Expression =
  | { kind: "column"; column: string }
  | { kind: "literal"; value: Cell }
  | { kind: "binary"; op: BinaryOp; left: Expression; right: Expression }
  | {
      kind: "call";
      fn: FunctionName;
      args: Expression[];
    };
export interface Aggregate {
  id: string;
  name: string;
  op: AggregateOp;
  column?: string;
}
export type Step = { id: string } & (
  | { kind: "select"; columns: string[] }
  | { kind: "filter"; expression: Expression }
  | { kind: "sort"; column: string; descending: boolean }
  | { kind: "derive"; column: Column; expression: Expression }
  | { kind: "group"; keys: string[]; aggregates: Aggregate[] }
  | {
      kind: "join";
      datasetId: string;
      left: string;
      right: string;
      how: JoinMode;
    }
);
export const col = (column: string): Expression => ({ kind: "column", column });
export const lit = (value: Cell): Expression => ({ kind: "literal", value });
export const binary = (
  op: BinaryOp,
  left: Expression,
  right: Expression,
): Expression => ({ kind: "binary", op, left, right });
export const uid = (): string => globalThis.crypto.randomUUID();

function infer(values: unknown[]): DataType {
  const present = values.filter((v) => v != null && v !== "");
  if (!present.length) return "string";
  if (
    present.every(
      (v) => typeof v === "boolean" || v === "true" || v === "false",
    )
  )
    return "boolean";
  if (
    present.every(
      (v) =>
        (typeof v === "number" || typeof v === "string") &&
        String(v).trim() !== "" &&
        Number.isFinite(Number(v)),
    )
  )
    return "number";
  if (
    present.every(
      (v) =>
        typeof v === "string" &&
        /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(v) &&
        Number.isFinite(Date.parse(v)),
    )
  )
    return "datetime";
  return "string";
}
export class DataFrame {
  private readonly data: TableData;
  constructor(data: TableData) {
    const ids = new Set<string>();
    for (const c of data.columns) {
      if (!c.id || ids.has(c.id))
        throw new Error(`Duplicate or empty column ID: ${c.id}`);
      ids.add(c.id);
      if (
        !dataTypes.includes(c.type) ||
        !Object.hasOwn(data.values, c.id) ||
        data.values[c.id].length !== data.rowIds.length
      )
        throw new Error(`Invalid column ${c.name}`);
    }
    if (new Set(data.columns.map((c) => c.name)).size !== data.columns.length)
      throw new Error("Column names must be unique");
    if (new Set(data.rowIds).size !== data.rowIds.length)
      throw new Error("Duplicate row IDs");
    this.data = {
      columns: data.columns.map((c) => Object.freeze({ ...c })),
      values: Object.fromEntries(
        data.columns.map((c) => [
          c.id,
          Object.freeze(
            data.values[c.id].map((v, i) => {
              try {
                return convert(v, c.type);
              } catch (e) {
                throw new Error(
                  `Row ${i + 1}, ${c.name}: ${(e as Error).message}`,
                  { cause: e },
                );
              }
            }),
          ),
        ]),
      ),
      rowIds: [...data.rowIds],
    } as TableData;
  }
  static fromRecords(
    records: Record<string, unknown>[],
    overrides: Record<string, DataType> = {},
  ): DataFrame {
    if (
      !Array.isArray(records) ||
      records.some((r) => !r || typeof r !== "object" || Array.isArray(r))
    )
      throw new Error("Expected a JSON array of flat records");
    const names = [...new Set(records.flatMap(Object.keys))];
    const columns = names.map((name, i) => ({
      id: `c${i}`,
      name,
      type: Object.hasOwn(overrides, name)
        ? overrides[name]
        : infer(
            records.map((r) => (Object.hasOwn(r, name) ? r[name] : undefined)),
          ),
    }));
    const values = Object.fromEntries(
      columns.map((c) => [
        c.id,
        records.map((r, i) => {
          try {
            return convert(
              Object.hasOwn(r, c.name) ? r[c.name] : undefined,
              c.type,
            );
          } catch (e) {
            throw new Error(
              `Row ${i + 1}, ${c.name}: ${(e as Error).message}`,
              {
                cause: e,
              },
            );
          }
        }),
      ]),
    );
    return new DataFrame({
      columns,
      values,
      rowIds: records.map((_, i) => `r${i}`),
    });
  }
  get columns(): readonly Column[] {
    return this.data.columns.slice();
  }
  get length(): number {
    return this.data.rowIds.length;
  }
  toJSON(): TableData {
    return {
      columns: this.data.columns.map((c) => ({ ...c })),
      values: Object.fromEntries(
        this.columns.map((c) => [c.id, [...this.data.values[c.id]]]),
      ),
      rowIds: [...this.data.rowIds],
    };
  }
  page(offset = 0, limit = 100): TableData {
    if (
      !Number.isInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(limit) ||
      limit < 0
    )
      throw new Error("Invalid page bounds");
    return {
      columns: this.data.columns.map((c) => ({ ...c })),
      values: Object.fromEntries(
        this.columns.map((c) => [
          c.id,
          this.data.values[c.id].slice(offset, offset + limit),
        ]),
      ),
      rowIds: this.data.rowIds.slice(offset, offset + limit),
    };
  }
  records(offset = 0, limit = this.length): Record<string, Cell>[] {
    return Array.from(
      { length: Math.max(0, Math.min(limit, this.length - offset)) },
      (_, i) =>
        Object.fromEntries(
          this.columns.map((c) => [c.name, this.data.values[c.id][offset + i]]),
        ),
    );
  }
  private require(id: string): Column {
    const c = this.columns.find((c) => c.id === id);
    if (!c) throw new Error(`Unknown column: ${id}`);
    return c;
  }
  private check(expr: Expression): void {
    if (expr.kind === "column") this.require(expr.column);
    if (expr.kind === "binary") {
      this.check(expr.left);
      this.check(expr.right);
    }
    if (expr.kind === "call") expr.args.forEach((e) => this.check(e));
  }
  private take(indices: number[]): DataFrame {
    return new DataFrame({
      columns: [...this.columns],
      values: Object.fromEntries(
        this.columns.map((c) => [
          c.id,
          indices.map((i) => this.data.values[c.id][i]),
        ]),
      ),
      rowIds: indices.map((i) => this.data.rowIds[i]),
    });
  }
  select(ids: string[]): DataFrame {
    return new DataFrame({
      columns: selectColumns(this.columns, ids),
      values: Object.fromEntries(ids.map((id) => [id, this.data.values[id]])),
      rowIds: this.data.rowIds,
    });
  }
  filter(expression: Expression): DataFrame {
    this.check(expression);
    const indices: number[] = [];
    for (let i = 0; i < this.length; i++) {
      const v = evaluate(expression, (id) => this.data.values[id][i]);
      if (v !== null && typeof v !== "boolean")
        throw new Error("Filter must return a boolean");
      if (v === true) indices.push(i);
    }
    return this.take(indices);
  }
  sort(column: string, descending = false): DataFrame {
    this.require(column);
    const v = this.data.values[column];
    return this.take(
      Array.from({ length: this.length }, (_, i) => i).sort((a, b) =>
        compareRows(v[a], v[b], a, b, descending),
      ),
    );
  }
  derive(column: Column, expression: Expression): DataFrame {
    this.check(expression);
    const columns = deriveColumns(this.columns, column);
    const values = {
      ...this.data.values,
      [column.id]: Array.from({ length: this.length }, (_, i) =>
        convert(
          evaluate(expression, (id) => this.data.values[id][i]),
          column.type,
        ),
      ),
    };
    return new DataFrame({
      columns,
      values,
      rowIds: this.data.rowIds,
    });
  }
  edit(rowId: string, column: string, value: unknown): DataFrame {
    const c = this.require(column),
      i = this.data.rowIds.indexOf(rowId);
    if (i < 0) throw new Error(`Unknown row: ${rowId}`);
    const values = {
      ...this.data.values,
      [column]: [...this.data.values[column]],
    };
    values[column][i] = convert(value, c.type);
    return new DataFrame({
      columns: [...this.columns],
      values,
      rowIds: this.data.rowIds,
    });
  }
  group(
    keys: string[],
    aggregates: Aggregate[],
    maxRows = DEFAULT_MAX_ROWS,
  ): DataFrame {
    const outColumns = groupColumns(this.columns, keys, aggregates);
    aggregates.forEach((a) => {
      if (aggregateDefinitions[a.op].requiresColumn && !a.column)
        throw new Error(`${a.op} requires a column`);
      if (a.column) {
        const c = this.require(a.column);
        if (aggregateDefinitions[a.op].numericInput && c.type !== "number")
          throw new Error(`${a.op} requires a numeric column`);
      }
    });
    const groups = new Map<string, number[]>();
    if (!keys.length) groups.set("[]", []);
    for (let i = 0; i < this.length; i++) {
      const key = JSON.stringify(keys.map((k) => this.data.values[k][i]));
      const indices = groups.get(key);
      if (indices) indices.push(i);
      else {
        if (groups.size >= maxRows)
          throw new Error(`Output exceeds ${maxRows} rows`);
        groups.set(key, [i]);
      }
    }
    const values: Record<string, Cell[]> = Object.fromEntries(
      outColumns.map((c) => [c.id, []]),
    );
    for (const [key, indices] of groups) {
      const keyValues = JSON.parse(key) as Cell[];
      keys.forEach((k, i) => values[k].push(keyValues[i]));
      for (const a of aggregates) {
        const vs = a.column
          ? indices
              .map((i) => this.data.values[a.column!][i])
              .filter((v) => v !== null)
          : [];
        values[a.id].push(calculateAggregate(a, vs, indices.length));
      }
    }
    return new DataFrame({
      columns: outColumns,
      values,
      rowIds: [...groups.keys()].map((k) => `g:${k}`),
    });
  }
  join(
    other: DataFrame,
    left: string,
    right: string,
    how: JoinMode = "inner",
    maxRows = DEFAULT_MAX_ROWS,
    namespace = "right",
  ): DataFrame {
    if (this.require(left).type !== other.require(right).type)
      throw new Error("Join key types must match");
    const rhs = other.data;
    const rightColumns = joinColumns(this.columns, other.columns, namespace);
    const columns = [...this.columns, ...rightColumns],
      values: Record<string, Cell[]> = Object.fromEntries(
        columns.map((c) => [c.id, []]),
      );
    const rowIds: string[] = [];
    const index = new Map<Cell, number[]>();
    rhs.values[right].forEach((v, i) => {
      if (v !== null) {
        const hit = index.get(v);
        if (hit) hit.push(i);
        else index.set(v, [i]);
      }
    });
    for (let i = 0; i < this.length; i++) {
      const key = this.data.values[left][i],
        matches = key === null ? undefined : index.get(key);
      for (const j of matches ?? (how === "left" ? [-1] : [])) {
        if (rowIds.length >= maxRows)
          throw new Error(`Output exceeds ${maxRows} rows`);
        this.columns.forEach((c) =>
          values[c.id].push(this.data.values[c.id][i]),
        );
        other.columns.forEach((c, n) =>
          values[rightColumns[n].id].push(j < 0 ? null : rhs.values[c.id][j]),
        );
        rowIds.push(
          JSON.stringify([this.data.rowIds[i], j < 0 ? null : rhs.rowIds[j]]),
        );
      }
    }
    return new DataFrame({ columns, values, rowIds });
  }
  sample(limit: number): DataFrame {
    if (!Number.isInteger(limit) || limit < 1)
      throw new Error("Sample limit must be positive");
    return this.take(
      Array.from({ length: Math.min(limit, this.length) }, (_, i) =>
        Math.floor((i * this.length) / Math.min(limit, this.length)),
      ),
    );
  }
}
export function importData(
  text: string,
  format: ImportFormat,
  overrides: Record<string, DataType> = {},
): DataFrame {
  const parsed = format === "csv" ? parseCSVTable(text) : undefined;
  if (parsed && !parsed.records.length)
    return new DataFrame({
      columns: parsed.headers.map((name, i) => ({
        id: `c${i}`,
        name,
        type: Object.hasOwn(overrides, name) ? overrides[name] : "string",
      })),
      values: Object.fromEntries(parsed.headers.map((_, i) => [`c${i}`, []])),
      rowIds: [],
    });
  const records: unknown = parsed ? parsed.records : JSON.parse(text);
  return DataFrame.fromRecords(records as Record<string, unknown>[], overrides);
}
export function exportCSV(frame: DataFrame): string {
  const escape = (v: Cell) => {
    const s = v === null ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const d = frame.toJSON();
  return [
    frame.columns.map((c) => escape(c.name)).join(","),
    ...d.rowIds.map((_, i) =>
      frame.columns.map((c) => escape(d.values[c.id][i])).join(","),
    ),
  ].join("\r\n");
}
export const exportJSON = (frame: DataFrame): string =>
  JSON.stringify(frame.records(), null, 2);

/** Stable qualified IDs with readable, collision-free display names. */
export function joinColumns(
  left: readonly Column[],
  right: readonly Column[],
  namespace = "right",
): Column[] {
  const names = new Set(left.map((c) => c.name));
  return right.map((c) => {
    let name = c.name;
    if (names.has(name)) {
      const base = `right.${c.name}`;
      name = base;
      let n = 2;
      while (names.has(name)) name = `${base} ${n++}`;
    }
    names.add(name);
    return { ...c, id: `${namespace}:${c.id}`, name };
  });
}

function selectColumns(
  columns: readonly Column[],
  ids: readonly string[],
): Column[] {
  return ids.map((id) => {
    const column = columns.find((c) => c.id === id);
    if (!column) throw new Error(`Unknown column: ${id}`);
    return column;
  });
}
function deriveColumns(columns: readonly Column[], column: Column): Column[] {
  return [...columns.filter((c) => c.id !== column.id), column];
}
function groupColumns(
  columns: readonly Column[],
  keys: string[],
  aggregates: Aggregate[],
): Column[] {
  return [
    ...selectColumns(columns, keys),
    ...aggregates.map((a): Column => ({
      id: a.id,
      name: a.name,
      type:
        aggregateDefinitions[a.op].outputType === "input" && a.column
          ? selectColumns(columns, [a.column])[0].type
          : "number",
    })),
  ];
}

/** Infer output columns without executing rows, using the dataframe's schema rules.
 * Missing references throw so callers can distinguish unavailable schemas.
 */
export function stepColumns(
  columns: readonly Column[],
  step: Step,
  resolve: (datasetId: string) => readonly Column[],
): Column[] {
  switch (step.kind) {
    case "select":
      return selectColumns(columns, step.columns);
    case "derive":
      return deriveColumns(columns, step.column);
    case "group":
      return groupColumns(columns, step.keys, step.aggregates);
    case "join":
      return [
        ...columns,
        ...joinColumns(columns, resolve(step.datasetId), step.id),
      ];
    case "filter":
    case "sort":
      return [...columns];
    default: {
      const unsupported: never = step;
      throw new Error(`Unsupported step: ${JSON.stringify(unsupported)}`);
    }
  }
}
