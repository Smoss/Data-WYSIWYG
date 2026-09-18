import { test, expect } from "@playwright/test";
import type { DashboardRecords } from "@data-wysiwyg/document";

for (const protocol of ["graphql", "mcp"] as const) {
  const label = protocol === "graphql" ? "GraphQL query" : "MCP tool";
  const responseLabel =
    protocol === "graphql" ? "Raw GraphQL response" : "Raw MCP response";
  const collection =
    protocol === "graphql"
      ? "response.data.sales"
      : "response.structuredContent.sales";
  test(`${protocol}: fetches, reapplies saved code, and reopens the snapshot offline`, async ({
    page,
  }) => {
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/");
    const panel = page.getByRole("region", { name: "Saved dashboards" });
    await panel
      .getByLabel("Dashboard name")
      .fill(`Saved GraphQL ${Date.now()}`);
    await page.getByRole("button", { name: label, exact: true }).click();
    if (protocol === "mcp")
      await page.getByLabel("Tool name", { exact: true }).fill("sales");
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(page.getByText(/Last successful run:/)).toBeVisible();
    await expect(page.getByText(/Last successful run:/)).toContainText(
      "3 rows",
    );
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
      (s) => s.lastRun?.kind === protocol,
    )!.lastRun;
    await page.getByText(responseLabel, { exact: true }).click();
    await expect(page.locator(".dw-graphql-response")).toContainText("sale-1");
    const initial = await page
      .getByLabel("JavaScript transformation", { exact: true })
      .inputValue();
    await page
      .getByLabel("JavaScript transformation", { exact: true })
      .fill(
        initial.replace(
          collection,
          `${collection}.filter(row => row.revenue >= 100)`,
        ),
      );
    await page.getByRole("button", { name: "Apply transformation" }).click();
    await expect(page.getByText(/Last successful run:/)).toContainText(
      "1 rows",
    );
    await page
      .getByLabel("JavaScript transformation", { exact: true })
      .fill("while (true) {}");
    await page.getByRole("button", { name: "Apply transformation" }).click();
    await expect(page.getByRole("alert")).toContainText(/timed out/, {
      timeout: 15000,
    });
    await expect(page.getByText(/Last successful run:/)).toContainText(
      "1 rows",
    );
    const edited = initial.replace(
      collection,
      `${collection}.filter(row => row.revenue >= 100)`,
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
    const usage = records.connectorUsages.find((u) => u.kind === protocol)!;
    expect(usage).toMatchObject({
      transformation: edited,
      [protocol === "graphql" ? "variables" : "arguments"]: "{}",
    });
    const snapshot = records.snapshots.find(
      (s) => s.datasetId === usage.datasetId,
    )!;
    expect(
      snapshot.lastRun?.kind === protocol && snapshot.lastRun.fetchedAt,
    ).toBe(firstRun?.kind === protocol && firstRun.fetchedAt);
    expect(snapshot.data.rowIds).toEqual(["sale-1"]);
    expect(JSON.stringify(records)).not.toContain("responseJSON");
    await page.screenshot({
      path: `test-results/${protocol}-editor.png`,
      fullPage: true,
    });
    await page.reload();
    await page.getByLabel("Enable demo connector").uncheck();
    await panel
      .getByRole("combobox", { name: "Saved dashboards", exact: true })
      .selectOption(records.dashboard.id);
    await panel.getByRole("button", { name: "Open saved dashboard" }).click();
    await expect(panel.getByRole("status")).toHaveText("Saved");
    await page
      .getByRole("button", { name: new RegExp(`${label}.*rows`) })
      .click();
    await expect(
      page.getByLabel("JavaScript transformation", { exact: true }),
    ).toHaveValue(edited);
    await expect(page.getByText(/Last successful run:/)).toContainText(
      "1 rows",
    );
    await expect(
      page.getByRole("button", { name: "Refresh", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Apply transformation" }),
    ).toBeDisabled();
    await expect(page.getByText(responseLabel, { exact: true })).toHaveCount(0);
  });
}
