import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: {
    alias: Object.fromEntries(
      ["data", "document", "worker", "assistant", "react"].map((p) => [
        `@data-wysiwyg/${p}`,
        fileURLToPath(new URL(`./packages/${p}/src/index.ts`, import.meta.url)),
      ]),
    ),
  },
  test: { include: ["tests/**/*.test.{ts,tsx}"], environment: "node" },
});
