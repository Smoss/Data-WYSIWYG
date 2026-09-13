import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { toDashboardRecords, createDocument } from "@data-wysiwyg/document";
import { SQLiteDashboardStore } from "../examples/playground/server/store";
import { createDashboardServer } from "../examples/playground/server/http";
import { createHttpDashboardStore } from "../examples/playground/src/storage";
import { persistenceDocument } from "./fixtures/persistence";
const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});
function database() {
  const dir = mkdtempSync(join(tmpdir(), "dashboard-test-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "test.sqlite");
  const store = new SQLiteDashboardStore(path);
  cleanups.push(() => store.close());
  return { store, path };
}
const records = (id = "a") =>
  toDashboardRecords(persistenceDocument(), { id, name: id });
it("uses six tables, isolates dashboard identities and persists across reopening", async () => {
  const { store, path } = database();
  await store.save(records());
  await store.save(records("b"));
  const reopened = new SQLiteDashboardStore(path);
  try {
    expect(await reopened.load("a")).toEqual(records());
    expect(await reopened.list()).toEqual([
      { id: "a", name: "a" },
      { id: "b", name: "b" },
    ]);
  } finally {
    reopened.close();
  }
  await store.save(
    toDashboardRecords(createDocument(), { id: "a", name: "Empty" }),
  );
  const db = new DatabaseSync(path);
  try {
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all(),
    ).toHaveLength(6);
    for (const table of [
      "Item",
      "Chart",
      "Transformation",
      "DatasetSnapshot",
      "ConnectorUsage",
    ])
      expect(
        db
          .prepare(
            `SELECT count(*) AS n FROM ${table} WHERE dashboard_id = 'a'`,
          )
          .get()?.n,
      ).toBe(0);
  } finally {
    db.close();
  }
  expect(await store.load("b")).toEqual(records("b"));
  await store.delete("b");
  await store.delete("b");
  expect(await store.load("b")).toBeNull();
});
it("rolls back mid-transaction errors, including already-deleted child rows", async () => {
  const { store, path } = database();
  await store.save(records());
  const db = new DatabaseSync(path);
  db.exec(
    "CREATE TRIGGER fail_chart BEFORE INSERT ON Chart BEGIN SELECT RAISE(ABORT, 'injected write failure'); END",
  );
  db.close();
  const update = records();
  update.dashboard.name = "Must roll back";
  await expect(store.save(update)).rejects.toThrow("injected write failure");
  expect(await store.load("a")).toEqual(records());
});
it("rejects invalid writes without changing existing data", async () => {
  const { store } = database();
  await store.save(records());
  const invalid = records();
  invalid.charts[0].dashboardId = "b";
  await expect(store.save(invalid)).rejects.toThrow();
  expect(await store.load("a")).toEqual(records());
});
it("serves the browser adapter and validates HTTP saves", async () => {
  const { store } = database();
  const server = createDashboardServer(store);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanups.push(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((e) => (e ? reject(e) : resolve()));
        server.closeAllConnections();
      }),
  );
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}/api/dashboards`;
  const client = createHttpDashboardStore(base);
  await client.save(records());
  expect(await client.load("a")).toEqual(records());
  expect(await client.list()).toEqual([{ id: "a", name: "a" }]);
  expect(
    (
      await fetch(`${base}/wrong`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(records()),
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await fetch(`${base}/a`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: "{",
      })
    ).status,
  ).toBe(400);
  expect(await client.load("a")).toEqual(records());
  await client.delete("a");
  expect(await client.load("a")).toBeNull();
});
