import { dataTypes, type DataType } from "./definitions.js";
import type { Cell } from "./index.js";
function normalizeDatetime(value: unknown): string {
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += "T00:00:00Z";
  else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s += "Z";
  return s;
}
function validateCalendarDate(s: string): void {
  const datePart = /^(\d{4})-(\d{2})-(\d{2})T/.exec(s);
  if (!datePart) return;
  const date = new Date(0);
  date.setUTCFullYear(
    Number(datePart[1]),
    Number(datePart[2]) - 1,
    Number(datePart[3]),
  );
  if (date.toISOString().slice(0, 10) !== s.slice(0, 10))
    throw new Error(`Invalid calendar date: ${s}`);
}
function convertDatetime(value: unknown): Cell | undefined {
  // Unzoned ISO values are interpreted as UTC, independent of the host timezone.
  const s = normalizeDatetime(value);
  validateCalendarDate(s);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s)))
    return new Date(s).toISOString();
}
function convertNumber(value: unknown): Cell | undefined {
  if (typeof value !== "number" && typeof value !== "string")
    throw new Error(`Cannot convert ${String(value)} to number`);
  const n = Number(value);
  if (Number.isFinite(n)) return n;
}
function convertBoolean(value: unknown): Cell | undefined {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
}
const converters = {
  string: String,
  number: convertNumber,
  boolean: convertBoolean,
  datetime: convertDatetime,
} satisfies Record<DataType, (value: unknown) => Cell | undefined>;
export function convert(value: unknown, type: DataType): Cell {
  if (!dataTypes.includes(type))
    throw new Error(`Unknown column type: ${type}`);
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
  if (type !== "string" && value === "") return null;
  const converted = converters[type](value);
  if (converted !== undefined) return converted;
  throw new Error(`Cannot convert ${JSON.stringify(value)} to ${type}`);
}
