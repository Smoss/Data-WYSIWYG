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
export const demoConnections: readonly Connection[] = [
  { id: "demo", name: "Demo connector (fixture)", connector },
];
