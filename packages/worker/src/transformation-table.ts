import { DataFrame, dataTypes, type TableData } from "@data-wysiwyg/data";
/** Validate the untrusted guest's wire format before dataframe normalization. */
export function transformationTable(value: unknown): TableData {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected TableData object.");
  const table = value as TableData;
  if (
    !Array.isArray(table.columns) ||
    !Array.isArray(table.rowIds) ||
    !table.values ||
    typeof table.values !== "object" ||
    Array.isArray(table.values)
  )
    throw new Error("TableData requires columns, rowIds and values.");
  if (table.rowIds.some((id) => typeof id !== "string" || !id))
    throw new Error("Row IDs must be nonempty strings.");
  for (const column of table.columns) {
    if (
      !column ||
      typeof column.id !== "string" ||
      !column.id ||
      typeof column.name !== "string" ||
      !dataTypes.includes(column.type)
    )
      throw new Error("Invalid TableData column.");
    const cells = table.values[column.id];
    if (
      !Object.hasOwn(table.values, column.id) ||
      !Array.isArray(cells) ||
      cells.length !== table.rowIds.length ||
      cells.some(
        (cell) =>
          cell !== null &&
          typeof cell !== "string" &&
          typeof cell !== "boolean" &&
          !(typeof cell === "number" && Number.isFinite(cell)),
      )
    )
      throw new Error(`Invalid TableData values for ${column.id}.`);
  }
  if (Object.keys(table.values).length !== table.columns.length)
    throw new Error("TableData values must match the columns.");
  return new DataFrame(table).toJSON();
}
