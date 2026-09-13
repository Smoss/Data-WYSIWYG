import { DatabaseSync } from "node:sqlite";
import {
  validateDashboardRecords,
  type DashboardRecords,
  type DashboardStore,
} from "@data-wysiwyg/document";

const children = {
  items: "Item",
  charts: "Chart",
  transformations: "Transformation",
  snapshots: "DatasetSnapshot",
  connectorUsages: "ConnectorUsage",
} as const;

/** Example host adapter. No SQLite dependency is shipped in the library. */
export class SQLiteDashboardStore implements DashboardStore {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS Dashboard (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS Item (
        dashboard_id TEXT NOT NULL REFERENCES Dashboard(id) ON DELETE CASCADE,
        id TEXT NOT NULL, position INTEGER NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY(dashboard_id, id), UNIQUE(dashboard_id, position)
      );
      CREATE TABLE IF NOT EXISTS Chart (
        dashboard_id TEXT NOT NULL REFERENCES Dashboard(id) ON DELETE CASCADE,
        id TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(dashboard_id, id)
      );
      CREATE TABLE IF NOT EXISTS Transformation (
        dashboard_id TEXT NOT NULL REFERENCES Dashboard(id) ON DELETE CASCADE,
        dataset_id TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL,
        payload TEXT NOT NULL, PRIMARY KEY(dashboard_id, dataset_id, id),
        UNIQUE(dashboard_id, dataset_id, position)
      );
      CREATE TABLE IF NOT EXISTS DatasetSnapshot (
        dashboard_id TEXT NOT NULL REFERENCES Dashboard(id) ON DELETE CASCADE,
        dataset_id TEXT NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY(dashboard_id, dataset_id)
      );
      CREATE TABLE IF NOT EXISTS ConnectorUsage (
        dashboard_id TEXT NOT NULL REFERENCES Dashboard(id) ON DELETE CASCADE,
        dataset_id TEXT NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY(dashboard_id, dataset_id)
      );
    `);
  }
  async list() {
    return this.db
      .prepare("SELECT id, name FROM Dashboard ORDER BY name, id")
      .all() as Array<{ id: string; name: string }>;
  }
  async load(id: string): Promise<DashboardRecords | null> {
    this.db.exec("BEGIN");
    try {
      const dashboard = this.db
        .prepare("SELECT payload FROM Dashboard WHERE id = ?")
        .get(id) as { payload: string } | undefined;
      if (!dashboard) {
        this.db.exec("COMMIT");
        return null;
      }
      const records: Record<string, unknown> = {
        dashboard: JSON.parse(dashboard.payload),
      };
      for (const [key, table] of Object.entries(children)) {
        records[key] = (
          this.db
            .prepare(`SELECT payload FROM ${table} WHERE dashboard_id = ?`)
            .all(id) as { payload: string }[]
        ).map((row) => JSON.parse(row.payload));
      }
      const result = validateDashboardRecords(records);
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  async save(input: DashboardRecords): Promise<void> {
    const r = validateDashboardRecords(input);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          "INSERT INTO Dashboard(id, name, payload) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, payload = excluded.payload",
        )
        .run(r.dashboard.id, r.dashboard.name, JSON.stringify(r.dashboard));
      for (const table of Object.values(children))
        this.db
          .prepare(`DELETE FROM ${table} WHERE dashboard_id = ?`)
          .run(r.dashboard.id);
      const item = this.db.prepare("INSERT INTO Item VALUES (?, ?, ?, ?)");
      for (const row of r.items)
        item.run(row.dashboardId, row.id, row.position, JSON.stringify(row));
      const chart = this.db.prepare("INSERT INTO Chart VALUES (?, ?, ?)");
      for (const row of r.charts)
        chart.run(row.dashboardId, row.id, JSON.stringify(row));
      const transformation = this.db.prepare(
        "INSERT INTO Transformation VALUES (?, ?, ?, ?, ?)",
      );
      for (const row of r.transformations)
        transformation.run(
          row.dashboardId,
          row.datasetId,
          row.id,
          row.position,
          JSON.stringify(row),
        );
      for (const key of ["snapshots", "connectorUsages"] as const) {
        const insert = this.db.prepare(
          `INSERT INTO ${children[key]} VALUES (?, ?, ?)`,
        );
        for (const row of r[key])
          insert.run(row.dashboardId, row.datasetId, JSON.stringify(row));
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  async delete(id: string): Promise<void> {
    this.db.prepare("DELETE FROM Dashboard WHERE id = ?").run(id);
  }
  close() {
    this.db.close();
  }
}
