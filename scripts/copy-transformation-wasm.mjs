import { createRequire } from "node:module";
import { copyFileSync } from "node:fs";
const require = createRequire(
  new URL("../packages/worker/package.json", import.meta.url),
);
copyFileSync(
  require.resolve("@jitl/quickjs-wasmfile-release-sync/wasm"),
  new URL("../packages/worker/dist/transformation.wasm", import.meta.url),
);
