type FieldState = "unquoted" | "quoted" | "closed";
/** Scan CSV syntax without interpreting headers or converting cell values. */
function scanCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    state: FieldState = "unquoted";
  const finishField = () => {
    row.push(field);
    field = "";
    state = "unquoted";
  };
  const finishRow = () => {
    finishField();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (state === "quoted") {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else state = "closed";
      continue;
    }
    switch (c) {
      case '"':
        if (field || state === "closed") throw new Error("Invalid CSV quote");
        state = "quoted";
        break;
      case ",":
        finishField();
        break;
      case "\n":
      case "\r":
        if (c === "\r" && text[i + 1] === "\n") i++;
        finishRow();
        break;
      default:
        if (state === "closed")
          throw new Error("Unexpected text after quoted CSV field");
        field += c;
    }
  }
  if (state === "quoted") throw new Error("Unterminated CSV quote");
  if (row.length || field || state === "closed") finishRow();
  return rows;
}
function validateHeaders(headers: string[]): void {
  if (
    headers.some((header) => !header.trim()) ||
    new Set(headers).size !== headers.length
  )
    throw new Error("CSV headers must be nonempty and unique");
}
function createRecords(
  headers: string[],
  rows: string[][],
): Record<string, string>[] {
  return rows.map((row, index) => {
    if (row.length !== headers.length)
      throw new Error(
        `CSV row ${index + 2} has ${row.length} fields; expected ${headers.length}`,
      );
    return Object.fromEntries(headers.map((header, i) => [header, row[i]]));
  });
}
export function parseCSVTable(text: string): {
  headers: string[];
  records: Record<string, string>[];
} {
  text = text.replace(/^\uFEFF/, "");
  if (!text.trim()) return { headers: [], records: [] };
  const [headers, ...rows] = scanCSV(text);
  validateHeaders(headers);
  return { headers, records: createRecords(headers, rows) };
}
export const parseCSV = (text: string): Record<string, string>[] =>
  parseCSVTable(text).records;
