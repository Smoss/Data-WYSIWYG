import { catalogConnection } from "./catalog-connection";
import { DataFrame, type Connector } from "@data-wysiwyg/data";
import type { Connection } from "@data-wysiwyg/react";

/** A deterministic fixture, not a SQL engine or a real database connection. */
const connector: Connector = {
  async discoverSchema() {
    return {
      tables: [
        {
          name: "sales",
          schema: "demo",
          kind: "table",
          description: "Demo fixture. Run SELECT * FROM demo.sales",
          columns: [
            {
              id: "region",
              name: "region",
              type: "string",
              nativeType: "text",
              nullable: false,
            },
            {
              id: "revenue",
              name: "revenue",
              type: "number",
              nativeType: "integer",
              nullable: false,
            },
          ],
        },
      ],
    };
  },
  async query(sql) {
    if (
      sql.trim().replace(/;$/, "").toLowerCase() !== "select * from demo.sales"
    ) {
      throw new Error("This demo supports only: SELECT * FROM demo.sales");
    }
    const frame = DataFrame.fromRecords([
      { region: "North", revenue: 120 },
      { region: "South", revenue: 80 },
      { region: "North", revenue: 60 },
    ]).toJSON();
    // Logical field IDs remain stable even if fields are later reordered.
    return {
      columns: frame.columns.map((column) => ({ ...column, id: column.name })),
      values: Object.fromEntries(
        frame.columns.map((column) => [column.name, frame.values[column.id]]),
      ),
      rowIds: frame.rowIds,
    };
  },
};
const graphqlConnector: import("@data-wysiwyg/data").GraphQLConnector = {
  async execute({ query, variables }) {
    if (!query.includes("sales"))
      return { errors: [{ message: "The fixture supports the sales field." }] };
    const rows = [
      { id: "sale-1", region: "North", revenue: 120 },
      { id: "sale-2", region: "South", revenue: 80 },
      { id: "sale-3", region: "North", revenue: 60 },
    ];
    return {
      data: {
        sales: rows.filter(
          (row) =>
            typeof variables.minRevenue !== "number" ||
            row.revenue >= variables.minRevenue,
        ),
      },
    };
  },
};
/** Deterministic MCP result fixture; a real host delegates execute to its MCP client. */
const mcpConnector: import("@data-wysiwyg/data").MCPConnector = {
  async execute({ name, arguments: args }) {
    if (name !== "sales")
      return {
        isError: true,
        content: [
          { type: "text", text: "The fixture supports the sales tool." },
        ],
      };
    const response = await graphqlConnector.execute({
      query: "{ sales }",
      variables: args,
    });
    return { content: [], structuredContent: response.data ?? null };
  },
};
export const demoConnections: readonly Connection[] = [
  {
    kind: "mcp",
    id: "demo-mcp",
    name: "Demo MCP (fixture)",
    connector: mcpConnector,
    assistant: {
      tools: [
        {
          name: "sales",
          description:
            "Sales fixture. Returns structuredContent.sales with id, region, revenue. Optional minRevenue filter.",
          readOnly: true,
          inputSchema: {
            type: "object",
            properties: { minRevenue: { type: "number" } },
            additionalProperties: false,
          },
        },
      ],
    },
  },
  {
    kind: "graphql",
    id: "demo-graphql",
    name: "Demo GraphQL (fixture)",
    connector: graphqlConnector,
    assistant: {
      schema:
        "type Sale { id: ID! region: String! revenue: Float! } type Query { sales(minRevenue: Float): [Sale!]! }",
      description:
        "Deterministic fixture. Use the minRevenue variable to filter results.",
    },
  },
  {
    kind: "sql",
    id: "demo",
    name: "Demo connector (fixture)",
    connector,
    assistant: {
      readOnly: true,
      dialect:
        "Fixture: only SELECT * FROM demo.sales is supported. Use derived datasets to group/filter.",
    },
  },
  catalogConnection,
];
