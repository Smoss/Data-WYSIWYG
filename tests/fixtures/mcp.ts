import type {
  DashboardDocument,
  MCPDatasetQuery,
} from "@data-wysiwyg/document";
export const mcpDefinition: MCPDatasetQuery = {
  kind: "mcp",
  connectionId: "mcp",
  tool: "sales",
  arguments: "{}",
  transformation:
    'return { columns: [{id:"id", name:"ID", type:"string"}], rowIds: [], values: {id: []} };',
};
export function mcpDocument(): DashboardDocument {
  return {
    version: 1,
    widgets: [],
    datasets: [
      {
        id: "mcp",
        name: "MCP tool",
        kind: "source",
        data: {
          columns: [{ id: "id", name: "ID", type: "string" }],
          rowIds: [],
          values: { id: [] },
        },
        query: {
          ...mcpDefinition,
          arguments: "{ unfinished draft",
          lastRun: {
            ...mcpDefinition,
            fetchedAt: "2026-09-13T12:00:00.000Z",
            completedAt: "2026-09-13T12:01:00.000Z",
          },
        },
      },
    ],
  };
}
