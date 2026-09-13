import { executeCatalog } from "../catalog/api.js";
import { createServer, type IncomingMessage } from "node:http";
import {
  validateDashboardRecords,
  type DashboardStore,
} from "@data-wysiwyg/document";

async function body(request: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64 * 1024 * 1024)
      throw new Error(
        "Dashboard exceeds the example server's 64 MiB request limit",
      );
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export function createDashboardServer(store: DashboardStore) {
  return createServer(async (request, response) => {
    const send = (status: number, value?: unknown) => {
      response.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      response.end(value === undefined ? undefined : JSON.stringify(value));
    };
    try {
      // This unauthenticated local example only accepts same-origin browser writes.
      const origin = request.headers.origin;
      if (origin && origin !== `http://${request.headers.host}`) {
        send(403, { error: "Cross-origin requests are not supported" });
        return;
      }
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      if (path === "/api/catalog/graphql") {
        if (request.method !== "POST") {
          send(405, { error: "Use POST with a GraphQL JSON request." });
          return;
        }
        try {
          if (!request.headers["content-type"]?.startsWith("application/json"))
            throw new Error("Expected application/json");
          send(200, await executeCatalog(await body(request)));
        } catch (error) {
          send(400, {
            error: error instanceof Error ? error.message : String(error),
          });
        }
        return;
      }
      if (path === "/api/dashboards" && request.method === "GET") {
        send(200, await store.list());
        return;
      }
      const match = /^\/api\/dashboards\/([^/]+)$/.exec(path);
      if (!match) {
        send(404, { error: "Not found" });
        return;
      }
      const id = decodeURIComponent(match[1]);
      if (request.method === "GET") {
        const records = await store.load(id);
        send(records ? 200 : 404, records ?? { error: "Dashboard not found" });
      } else if (request.method === "PUT") {
        let records;
        try {
          if (!request.headers["content-type"]?.startsWith("application/json"))
            throw new Error("Expected application/json");
          records = validateDashboardRecords(await body(request));
          if (records.dashboard.id !== id)
            throw new Error("Dashboard ID does not match URL");
        } catch (error) {
          send(400, { error: (error as Error).message });
          return;
        }
        await store.save(records);
        send(204);
      } else if (request.method === "DELETE") {
        await store.delete(id);
        send(204);
      } else send(405, { error: "Method not allowed" });
    } catch (error) {
      send(500, { error: (error as Error).message });
    }
  });
}
