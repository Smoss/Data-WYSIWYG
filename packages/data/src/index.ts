export type DataType = "string" | "number" | "boolean" | "datetime";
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
export type BinaryOp =
  "+" | "-" | "*" | "/" | "==" | "!=" | ">" | ">=" | "<" | "<=" | "and" | "or";
export type Expression =
  | { kind: "column"; column: string }
  | { kind: "literal"; value: Cell }
  | { kind: "binary"; op: BinaryOp; left: Expression; right: Expression }
  | {
      kind: "call";
      fn: "lower" | "upper" | "length" | "contains" | "not" | "isNull";
      args: Expression[];
    };
export interface Aggregate {
  id: string;
  name: string;
  op: "count" | "sum" | "mean" | "min" | "max";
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
      how: "inner" | "left";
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
const types: DataType[] = ["string", "number", "boolean", "datetime"];
export function convert(value: unknown, type: DataType): Cell {
  if (!types.includes(type)) throw new Error(`Unknown column type: ${type}`);
  if (
    value === undefined ||
    value === null ||
    (typeof value === "number" && Number.isNaN(value))
  )
    return null;
  if (
    !["string", "number", "boolean"].includes(typeof value) &&
    !(value instanceof Date)
  )
    throw new Error("Nested values are unsupported. Use flat records.");
  if (type === "string") return String(value);
  if (value === "") return null;
  if (type === "number") {
    if (typeof value !== "number" && typeof value !== "string")
      throw new Error(`Cannot convert ${String(value)} to number`);
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  if (type === "boolean") {
    if (value === true || value === "true") return true;
    if (value === false || value === "false") return false;
  }
  if (type === "datetime") {
    // Unzoned ISO values are interpreted as UTC, independent of the host timezone.
    let s = value instanceof Date ? value.toISOString() : String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += "T00:00:00Z";
    else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s))
      s += "Z";
    const datePart = /^(\d{4})-(\d{2})-(\d{2})T/.exec(s);
    if (datePart) {
      const date = new Date(0);
      date.setUTCFullYear(
        Number(datePart[1]),
        Number(datePart[2]) - 1,
        Number(datePart[3]),
      );
      if (date.toISOString().slice(0, 10) !== s.slice(0, 10))
        throw new Error(`Invalid calendar date: ${s}`);
    }
    if (/^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s)))
      return new Date(s).toISOString();
  }
  throw new Error(`Cannot convert ${JSON.stringify(value)} to ${type}`);
}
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
function evaluate(expr: Expression, get: (id: string) => Cell): Cell {
  if (expr.kind === "column") return get(expr.column);
  if (expr.kind === "literal") return expr.value;
  if (expr.kind === "call") {
    const a = expr.args.map((e) => evaluate(e, get));
    const arity = expr.fn === "contains" ? 2 : 1;
    if (a.length !== arity)
      throw new Error(`${expr.fn} needs ${arity} arguments`);
    if (expr.fn === "isNull") return a[0] === null;
    if (a.some((v) => v === null)) return null;
    if (expr.fn === "not") {
      if (typeof a[0] !== "boolean") throw new Error("not requires a boolean");
      return !a[0];
    }
    if (typeof a[0] !== "string")
      throw new Error(`${expr.fn} requires a string`);
    switch (expr.fn) {
      case "lower":
        return a[0].toLowerCase();
      case "upper":
        return a[0].toUpperCase();
      case "length":
        return a[0].length;
      case "contains":
        return a[0].includes(String(a[1]));
    }
  }
  if (expr.kind !== "binary") throw new Error("Invalid expression");
  const l = evaluate(expr.left, get),
    r = evaluate(expr.right, get);
  if (l === null || r === null) return null;
  if (expr.op === "and" || expr.op === "or") {
    if (typeof l !== "boolean" || typeof r !== "boolean")
      throw new Error("Logical operators require booleans");
    return expr.op === "and" ? l && r : l || r;
  }
  if (expr.op === "==") return l === r;
  if (expr.op === "!=") return l !== r;
  if (typeof l !== typeof r)
    throw new Error("Operands must have matching types");
  switch (expr.op) {
    case ">":
      return l > r;
    case ">=":
      return l >= r;
    case "<":
      return l < r;
    case "<=":
      return l <= r;
    default: {
      if (typeof l !== "number" || typeof r !== "number")
        throw new Error("Arithmetic requires numbers");
      const n =
        expr.op === "+"
          ? l + r
          : expr.op === "-"
            ? l - r
            : expr.op === "*"
              ? l * r
              : r === 0
                ? NaN
                : l / r;
      return Number.isFinite(n) ? n : null;
    }
  }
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
        !types.includes(c.type) ||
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
            throw new Error(`Row ${i + 1}, ${c.name}: ${(e as Error).message}`);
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
        v[a] === null
          ? v[b] === null
            ? a - b
            : 1
          : v[b] === null
            ? -1
            : (v[a]! < v[b]! ? -1 : v[a]! > v[b]! ? 1 : 0) *
                (descending ? -1 : 1) || a - b,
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
    maxRows = 1_000_000,
  ): DataFrame {
    const outColumns = groupColumns(this.columns, keys, aggregates);
    aggregates.forEach((a) => {
      if (a.op !== "count" && !a.column)
        throw new Error(`${a.op} requires a column`);
      if (a.column) {
        const c = this.require(a.column);
        if (["sum", "mean"].includes(a.op) && c.type !== "number")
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
        let result: Cell = null;
        if (a.op === "count") result = a.column ? vs.length : indices.length;
        else if (vs.length) {
          if (a.op === "sum" || a.op === "mean") {
            result = vs.reduce<number>((s, v) => s + Number(v), 0);
            if (a.op === "mean") result /= vs.length;
          } else
            result = vs.reduce((s, v) =>
              a.op === "min" ? (v! < s! ? v : s) : v! > s! ? v : s,
            );
        }
        values[a.id].push(result);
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
    how: "inner" | "left" = "inner",
    maxRows = 1_000_000,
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
// RFC 4180-style parser: quoted newlines, escaped quotes, CRLF, BOM and ragged-row errors.
function parseCSVTable(text: string): {
  headers: string[];
  records: Record<string, string>[];
} {
  text = text.replace(/^\uFEFF/, "");
  if (!text.trim()) return { headers: [], records: [] };
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else field += c;
      continue;
    }
    if (c === '"') {
      if (field || closed) throw new Error("Invalid CSV quote");
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
      closed = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      closed = false;
    } else {
      if (closed) throw new Error("Unexpected text after quoted CSV field");
      field += c;
    }
  }
  if (quoted) throw new Error("Unterminated CSV quote");
  if (row.length || field || closed) {
    row.push(field);
    rows.push(row);
  }
  const headers = rows.shift()!;
  if (
    headers.some((h) => !h.trim()) ||
    new Set(headers).size !== headers.length
  )
    throw new Error("CSV headers must be nonempty and unique");
  return {
    headers,
    records: rows.map((r, i) => {
      if (r.length !== headers.length)
        throw new Error(
          `CSV row ${i + 2} has ${r.length} fields; expected ${headers.length}`,
        );
      return Object.fromEntries(headers.map((h, j) => [h, r[j]]));
    }),
  };
}
export const parseCSV = (text: string): Record<string, string>[] =>
  parseCSVTable(text).records;
export function importData(
  text: string,
  format: "csv" | "json",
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
        (a.op === "min" || a.op === "max") && a.column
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
