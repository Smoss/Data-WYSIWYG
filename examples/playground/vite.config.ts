import { defineConfig } from "vite";
const proxy = {
  "/api/dashboards": {
    target: `http://127.0.0.1:${process.env.DASHBOARD_API_PORT ?? 5174}`,
  },
};
export default defineConfig({ server: { proxy }, preview: { proxy } });
