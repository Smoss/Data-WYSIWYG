import { describe, expect, it } from "vitest";
import {
  deserializeDocument,
  serializeDocument,
  toDashboardRecords,
  fromDashboardRecords,
  deserializeDashboardRecords,
  serializeDashboardRecords,
} from "@data-wysiwyg/document";
import { graphqlDocument } from "./fixtures/graphql.js";
import { mcpDocument } from "./fixtures/mcp.js";
import { SQLiteDashboardStore } from "../examples/playground/server/store.js";
describe.each([
  {
    protocol: "GraphQL",
    document: graphqlDocument,
    argumentField: "variables",
  },
  { protocol: "MCP", document: mcpDocument, argumentField: "arguments" },
])("$protocol persistence", ({ document, argumentField }) => {
  it("round trips saved code, unfinished drafts, empty schema and exact successful provenance", () => {
    const doc = document();
    expect(deserializeDocument(serializeDocument(doc))).toEqual(doc);
    const records = toDashboardRecords(doc, { id: "gql", name: "GraphQL" });
    expect(
      fromDashboardRecords(
        deserializeDashboardRecords(serializeDashboardRecords(records)),
      ),
    ).toEqual(doc);
    expect(records.snapshots[0].lastRun).toMatchObject({
      [argumentField]: "{}",
      fetchedAt: "2026-09-13T12:00:00.000Z",
    });
    expect(records.connectorUsages[0]).toMatchObject({
      [argumentField]: "{ unfinished draft",
    });
  });
  it("strips runtime data from portable documents and records", () => {
    const doc = document();
    Object.assign(doc.datasets[0], {
      responseJSON: "PRIVATE_RESPONSE",
      connector: { secret: "PRIVATE_KEY" },
    });
    if (doc.datasets[0].kind === "source")
      Object.assign(doc.datasets[0].query!, {
        responseJSON: "PRIVATE_RESPONSE",
      });
    const text = serializeDocument(doc);
    const recordsText = serializeDashboardRecords(
      toDashboardRecords(doc, { id: "g", name: "g" }),
    );
    expect(text + recordsText).not.toMatch(/PRIVATE_RESPONSE|PRIVATE_KEY/);
  });
  it("saves and reloads connector data through SQLite JSON payloads", async () => {
    const store = new SQLiteDashboardStore(":memory:");
    try {
      const doc = document();
      await store.save(toDashboardRecords(doc, { id: "gql", name: "GraphQL" }));
      expect(fromDashboardRecords((await store.load("gql"))!)).toEqual(doc);
    } finally {
      store.close();
    }
  });
  it("loads a never-run usage without a snapshot and rejects mismatched provenance", () => {
    const records = toDashboardRecords(document(), {
      id: "gql",
      name: "gql",
    });
    records.snapshots[0].lastRun = {
      kind: "sql",
      connectionId: "sql",
      sql: "select 1",
      completedAt: "2026-09-13T12:00:00.000Z",
    };
    expect(() => fromDashboardRecords(records)).toThrow();
    records.snapshots = [];
    expect(fromDashboardRecords(records).datasets[0]).toMatchObject({
      data: { columns: [], rowIds: [], values: {} },
    });
  });
});
