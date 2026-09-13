import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SQLiteDashboardStore } from "./store.js";
import { createDashboardServer } from "./http.js";

const path =
  process.env.DASHBOARD_DB_PATH ??
  fileURLToPath(new URL("../.data/dashboards.sqlite", import.meta.url));
if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
const store = new SQLiteDashboardStore(path);
const server = createDashboardServer(store);
const port = Number(process.env.DASHBOARD_API_PORT ?? 5174);
server.listen(port, "127.0.0.1", () =>
  console.log(`Dashboard API: http://127.0.0.1:${port} (${path})`),
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    server.close(() => {
      store.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
