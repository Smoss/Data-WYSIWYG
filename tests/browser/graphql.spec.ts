import { test, expect } from "@playwright/test";
import type { DashboardRecords } from "@data-wysiwyg/document";

test("fetches GraphQL, reapplies saved code without fetching, and reopens the snapshot offline", async ({
  page,
}) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/");
  const panel = page.getByRole("region", { name: "Saved dashboards" });
  await panel.getByLabel("Dashboard name").fill(`Saved GraphQL ${Date.now()}`);
  await page
    .getByRole("button", { name: "GraphQL query", exact: true })
    .click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText(/Last successful run:/)).toBeVisible();
  await expect(page.getByText(/Last successful run:/)).toContainText("3 rows");
  const firstSave = page.waitForResponse(
    (r) =>
      r.request().method() === "PUT" && r.url().includes("/api/dashboards/"),
  );
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  const firstSaved = await firstSave;
  const firstRecords: DashboardRecords = await (
    await page.request.get(firstSaved.url())
  ).json();
  const firstRun = firstRecords.snapshots.find(
    (s) => s.lastRun?.kind === "graphql",
  )!.lastRun;
  await page.getByText("Raw GraphQL response", { exact: true }).click();
  await expect(page.locator(".dw-graphql-response")).toContainText("sale-1");
  const initial = await page
    .getByLabel("JavaScript transformation", { exact: true })
    .inputValue();
  await page
    .getByLabel("JavaScript transformation", { exact: true })
    .fill(
      initial.replace(
        "response.data.sales",
        "response.data.sales.filter(row => row.revenue >= 100)",
      ),
    );
  await page.getByRole("button", { name: "Apply transformation" }).click();
  await expect(page.getByText(/Last successful run:/)).toContainText("1 rows");
  await page
    .getByLabel("JavaScript transformation", { exact: true })
    .fill("while (true) {}");
  await page.getByRole("button", { name: "Apply transformation" }).click();
  await expect(page.getByRole("alert")).toContainText(/timed out/, {
    timeout: 15000,
  });
  await expect(page.getByText(/Last successful run:/)).toContainText("1 rows");
  const edited = initial.replace(
    "response.data.sales",
    "response.data.sales.filter(row => row.revenue >= 100)",
  );
  await page
    .getByLabel("JavaScript transformation", { exact: true })
    .fill(edited);
  await page.getByRole("button", { name: "Apply transformation" }).click();
  await expect(
    page.getByRole("button", { name: "Refresh", exact: true }),
  ).toBeEnabled();
  const saving = page.waitForResponse(
    (r) =>
      r.request().method() === "PUT" && r.url().includes("/api/dashboards/"),
  );
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  const response = await saving;
  expect(response.status()).toBe(204);
  const records: DashboardRecords = await (
    await page.request.get(response.url())
  ).json();
  const usage = records.connectorUsages.find((u) => u.kind === "graphql")!;
  expect(usage).toMatchObject({ transformation: edited, variables: "{}" });
  const snapshot = records.snapshots.find(
    (s) => s.datasetId === usage.datasetId,
  )!;
  expect(
    snapshot.lastRun?.kind === "graphql" && snapshot.lastRun.fetchedAt,
  ).toBe(firstRun?.kind === "graphql" && firstRun.fetchedAt);
  expect(snapshot.data.rowIds).toEqual(["sale-1"]);
  expect(JSON.stringify(records)).not.toContain("responseJSON");
  await page.screenshot({
    path: "test-results/graphql-editor.png",
    fullPage: true,
  });
  await page.reload();
  await page.getByLabel("Enable demo connector").uncheck();
  await panel
    .getByRole("combobox", { name: "Saved dashboards", exact: true })
    .selectOption(records.dashboard.id);
  await panel.getByRole("button", { name: "Open saved dashboard" }).click();
  await expect(panel.getByRole("status")).toHaveText("Saved");
  await page.getByRole("button", { name: /GraphQL query.*rows/ }).click();
  await expect(
    page.getByLabel("JavaScript transformation", { exact: true }),
  ).toHaveValue(edited);
  await expect(page.getByText(/Last successful run:/)).toContainText("1 rows");
  await expect(
    page.getByRole("button", { name: "Refresh", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Apply transformation" }),
  ).toBeDisabled();
  await expect(
    page.getByText("Raw GraphQL response", { exact: true }),
  ).toHaveCount(0);
});
