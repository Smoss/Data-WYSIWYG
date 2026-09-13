import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const cwd = fileURLToPath(new URL("../", import.meta.url));
const preview = process.argv.includes("--preview");
const env = { ...process.env };
const processes = [
  spawn(
    process.execPath,
    ["--import", "tsx", "examples/playground/server/main.ts"],
    { cwd, env, stdio: "inherit" },
  ),
  spawn(
    "pnpm",
    [
      "--filter",
      "@data-wysiwyg/playground",
      "exec",
      "vite",
      ...(preview ? ["preview"] : []),
      "--host",
      "127.0.0.1",
      "--port",
      preview ? "4173" : "5173",
      "--strictPort",
    ],
    { cwd, env, stdio: "inherit" },
  ),
];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of processes) child.kill("SIGTERM");
  process.exitCode = code;
}
for (const child of processes) {
  child.on("error", (error) => {
    console.error(error);
    stop(1);
  });
  child.on("exit", (code) => stop(code ?? 1));
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
