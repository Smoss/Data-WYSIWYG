import type { MCPRequest, MCPResponse, JSONValue } from "@data-wysiwyg/data";
import type { MCPDatasetQuery } from "@data-wysiwyg/document";
import { assertJSON } from "./json.js";

export const MCP_STARTER = `// response is the full MCP tool result. Return TableData.
// Adapt the collection and fields to your tool. Keep column IDs stable.
const rows = response.structuredContent.sales;
return {
  columns: [
    { id: "region", name: "Region", type: "string" },
    { id: "revenue", name: "Revenue", type: "number" }
  ],
  rowIds: rows.map(row => String(row.id)),
  values: {
    region: rows.map(row => row.region),
    revenue: rows.map(row => row.revenue)
  }
};`;

export function mcpRequest(definition: MCPDatasetQuery): MCPRequest {
  if (!definition.tool.trim()) throw new Error("Enter an MCP tool name.");
  let args: unknown;
  try {
    args = JSON.parse(definition.arguments);
  } catch {
    throw new Error("Arguments must be valid JSON.");
  }
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw new Error("Arguments must be a JSON object.");
  assertJSON(args);
  return {
    name: definition.tool,
    arguments: args as Record<string, JSONValue>,
  };
}
export function mcpResponseJSON(response: MCPResponse): string {
  assertJSON(response);
  if (
    !response ||
    typeof response !== "object" ||
    Array.isArray(response) ||
    !Array.isArray(response.content) ||
    response.content.some(
      (block) =>
        !block ||
        typeof block !== "object" ||
        Array.isArray(block) ||
        typeof block.type !== "string",
    ) ||
    (response.isError !== undefined && typeof response.isError !== "boolean")
  )
    throw new Error("Malformed MCP response.");
  if (response.isError) {
    const details = response.content
      .filter(
        (block) => block.type === "text" && typeof block.text === "string",
      )
      .map((block) => block.text)
      .join("; ");
    throw new Error(`MCP tool failed${details ? `: ${details}` : "."}`);
  }
  return JSON.stringify(response);
}
