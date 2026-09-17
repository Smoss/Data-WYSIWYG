import {
  DataFrame,
  DEFAULT_MAX_ROWS,
  type TableData,
} from "@data-wysiwyg/data";
import type { DatasetQuery, ExecutionOptions } from "@data-wysiwyg/document";
import {
  transformJSONResponse,
  type TransformationOptions,
} from "@data-wysiwyg/worker";
import type { Connection } from "./connections.js";
import { graphqlRequest, graphqlResponseJSON } from "./graphql.js";
import { mcpRequest, mcpResponseJSON } from "./mcp.js";

/** Shared by the assistant and visual JSON query editor. */
export async function fetchJSONQuery(
  query: Exclude<DatasetQuery, { kind: "sql" }>,
  connection: Connection,
): Promise<string> {
  if (query.kind === "graphql" && connection.kind === "graphql")
    return graphqlResponseJSON(
      await connection.connector.execute(graphqlRequest(query)),
    );
  if (query.kind === "mcp" && connection.kind === "mcp")
    return mcpResponseJSON(
      await connection.connector.execute(mcpRequest(query)),
    );
  throw new Error("Connection does not match the dataset protocol.");
}
export function checkedTable(
  table: TableData,
  options?: ExecutionOptions,
): TableData {
  const max = options?.maxRows ?? DEFAULT_MAX_ROWS;
  if (table.rowIds.length > max) throw new Error(`Output exceeds ${max} rows.`);
  return new DataFrame(table).toJSON();
}
export async function transformQueryResult(
  source: string,
  responseJSON: string,
  options?: TransformationOptions,
  executionOptions?: ExecutionOptions,
): Promise<TableData> {
  return checkedTable(
    await transformJSONResponse(source, responseJSON, options),
    executionOptions,
  );
}
