import { test, expect } from "@playwright/test";
import type { DashboardRecords } from "@data-wysiwyg/document";

test("saves six collections, reopens snapshots offline, and preserves edited SQL", async ({
  page,
}) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/");
  const panel = page.getByRole("region", { name: "Saved dashboards" });
  await panel.getByLabel("Dashboard name").fill(`Saved SQL ${Date.now()}`);
  await page
    .getByRole("button", { name: "Database query", exact: true })
    .click();
  await page
    .getByLabel("SQL", { exact: true })
    .fill("SELECT * FROM demo.sales");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText(/Last successful run:/)).toBeVisible();
  await page
    .getByLabel("SQL", { exact: true })
    .fill("SELECT draft FROM demo.sales");
  // Save while SQL is focused; this exercises committing the current draft.
  const saving = page.waitForResponse(
    (r) =>
      r.request().method() === "PUT" && r.url().includes("/api/dashboards/"),
  );
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  const response = await saving;
  expect(response.status()).toBe(204);
  const url = response.url();
  await expect(panel.getByRole("status")).toHaveText("Saved");
  const stored: DashboardRecords = await (await page.request.get(url)).json();
  expect(stored.connectorUsages[0]).toMatchObject({
    kind: "sql",
    sql: "SELECT draft FROM demo.sales",
  });
  expect(
    stored.snapshots.find((s) => s.connectorUsageId)?.lastRun,
  ).toMatchObject({ kind: "sql", sql: "SELECT * FROM demo.sales" });
  expect(stored.charts.length).toBeGreaterThan(0);
  expect(stored.items.length).toBeGreaterThan(stored.charts.length);
  await page.reload();
  await page.getByLabel("Enable demo connector").uncheck();
  await panel
    .getByRole("combobox", { name: "Saved dashboards", exact: true })
    .selectOption(stored.dashboard.id);
  await panel.getByRole("button", { name: "Open saved dashboard" }).click();
  await expect(panel.getByRole("status")).toHaveText("Saved");
  await page.getByRole("button", { name: /Database query.*rows/ }).click();
  await expect(page.getByLabel("SQL", { exact: true })).toHaveValue(
    "SELECT draft FROM demo.sales",
  );
  await expect(
    page.getByText(/Connection unavailable. Saved results remain available/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(
    page.getByRole("img", { name: /area chart: U.S. GDP/ }),
  ).toBeVisible();
});

test("handles failed loads and saves, in-flight edits, Save As and discard confirmation", async ({
  page,
}) => {
  await page.goto("/");
  const panel = page.getByRole("region", { name: "Saved dashboards" });
  await panel.getByLabel("Dashboard name").fill(`Original ${Date.now()}`);
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Saved");
  const originalId = await panel
    .getByRole("combobox", { name: "Saved dashboards", exact: true })
    .inputValue();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/dashboards/*", async (route) => {
    if (route.request().method() === "PUT") {
      await pending;
      await route.continue();
    } else await route.continue();
  });
  await panel.getByLabel("Dashboard name").fill("Sent name");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Saving…");
  await expect(
    panel.getByRole("button", { name: "Save As", exact: true }),
  ).toBeDisabled();
  await panel.getByLabel("Dashboard name").fill("Newer edit");
  release();
  await expect(panel.getByRole("status")).toHaveText("Unsaved changes");
  await page.unroute("**/api/dashboards/*");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "New document", exact: true }).click();
  await expect(panel.getByLabel("Dashboard name")).toHaveValue("Newer edit");
  await page.route("**/api/dashboards/*", (route) =>
    route.fulfill({ status: 500, json: { error: "Storage offline" } }),
  );
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("Storage offline");
  page.once("dialog", (dialog) => dialog.accept());
  await panel.getByRole("button", { name: "Open saved dashboard" }).click();
  await expect(panel.getByRole("alert")).toContainText("Dashboard load failed");
  await expect(panel.getByLabel("Dashboard name")).toHaveValue("Newer edit");
  await page.unroute("**/api/dashboards/*");
  await panel.getByRole("button", { name: "Save As", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Saved");
  expect(
    await panel
      .getByRole("combobox", { name: "Saved dashboards", exact: true })
      .inputValue(),
  ).not.toBe(originalId);
});
