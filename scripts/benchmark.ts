import { performance } from "node:perf_hooks";
import os from "node:os";
import { DataFrame, binary, col, lit } from "@data-wysiwyg/data";
const records = Array.from({ length: 100_000 }, (_, i) =>
  Object.fromEntries(
    Array.from({ length: 20 }, (_, j) => [
      `field${j}`,
      j === 0 ? i % 100 : i * (j + 1),
    ]),
  ),
);
const start = performance.now();
const frame = DataFrame.fromRecords(records);
const imported = performance.now();
const filtered = frame.filter(binary(">=", col("c1"), lit(100_000)));
const filteredAt = performance.now();
const grouped = frame.group(
  ["c0"],
  [{ id: "total", name: "total", op: "sum", column: "c1" }],
);
const groupedAt = performance.now();
const report = {
  machine: os.cpus()[0].model,
  platform: `${os.platform()} ${os.arch()}`,
  node: process.version,
  rows: 100_000,
  columns: 20,
  importMs: Math.round(imported - start),
  filterMs: Math.round(filteredAt - imported),
  groupMs: Math.round(groupedAt - filteredAt),
  filteredRows: filtered.length,
  groups: grouped.length,
};
console.log(JSON.stringify(report, null, 2));
if (report.filterMs > 2000 || report.groupMs > 2000) process.exitCode = 1;
