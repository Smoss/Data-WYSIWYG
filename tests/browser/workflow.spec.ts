import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => { page.on("dialog", dialog => dialog.accept()); });
test("GDP opens by default, filters years, and stays editable in preview", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("img", { name: "area chart: U.S. GDP over time · nominal, 97 marks" })).toBeVisible();
  await page.getByLabel("Explore a period · year range minimum", { exact: true }).fill("2000");
  await expect(page.getByRole("img", { name: "area chart: U.S. GDP over time · nominal, 26 marks" })).toBeVisible();
  await page.getByRole("button", { name: "Select U.S. GDP over time · nominal", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("GDP since 2000");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("img", { name: "area chart: GDP since 2000, 26 marks" })).toBeVisible();
  await page.getByRole("button", { name: "Load U.S. GDP", exact: true }).click();
  await expect(page.getByRole("img", { name: "area chart: U.S. GDP over time · nominal, 97 marks" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("us-gdp-editor.png"), fullPage: true });
});
test("upload, edit, join, group, chart, filter and document round trip", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Upload dataset", { exact: true }).setInputFiles({
    name: "sales.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("region,amount\nA,10\nA,20\nB,30"),
  });
  await expect(page.getByRole("dialog")).toContainText("3 rows");
  await page.getByRole("button", { name: "Add dataset", exact: true }).click();
  await page.getByRole("button", { name: /sales.*rows/ }).click();
  const cell = page.getByLabel("Row 1 amount", { exact: true });
  await cell.fill("15");
  await cell.press("Enter");
  await page.getByLabel("Upload dataset", { exact: true }).setInputFiles({
    name: "regions.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      '[{"region":"A","label":"Alpha"},{"region":"B","label":"Beta"}]',
    ),
  });
  await expect(page.getByRole("dialog")).toContainText("2 rows");
  await page.getByRole("button", { name: "Add dataset", exact: true }).click();
  await page.getByRole("button", { name: /sales.*rows/ }).click();
  await page
    .getByRole("button", { name: "＋ Derived dataset", exact: true })
    .click();
  await page
    .getByLabel("Add transformation", { exact: true })
    .selectOption("join");
  await page
    .getByRole("combobox", { name: "Join dataset", exact: true })
    .selectOption({ label: "regions" });
  await page
    .getByLabel("Left key", { exact: true })
    .selectOption({ label: "region" });
  await page
    .getByLabel("Right key", { exact: true })
    .selectOption({ label: "region" });
  await page
    .getByLabel("Add transformation", { exact: true })
    .selectOption("group");
  const step = page.getByRole("region", { name: "Step 2 group", exact: true });
  await step
    .getByRole("combobox", { name: "Aggregate", exact: true })
    .selectOption("sum");
  await step
    .getByLabel("Aggregate column", { exact: true })
    .selectOption({ label: "amount" });
  await step.getByLabel("Output name", { exact: true }).fill("Revenue");
  await expect(page.getByLabel("Dataset editor")).toContainText("2 rows");
  await page.getByRole("button", { name: "bar", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("Revenue by region");
  await page
    .getByLabel("X field", { exact: true })
    .selectOption({ label: "region" });
  await page
    .getByLabel("Y field", { exact: true })
    .selectOption({ label: "Revenue" });
  await expect(
    page.getByRole("img", { name: /bar chart: Revenue by region/ }),
  ).toBeVisible();
  await page.getByLabel("Widget w", { exact: true }).fill("8");
  await page.getByLabel("Widget w", { exact: true }).press("Tab");
  await page
    .getByRole("button", { name: "category filter", exact: true })
    .click();
  await page
    .getByLabel("Filter column", { exact: true })
    .selectOption({ label: "region" });
  await page
    .getByLabel("Filter value", { exact: true })
    .selectOption({ label: "A" });
  await expect(
    page.getByRole("img", { name: /bar chart: Revenue by region, 1 marks/ }),
  ).toBeVisible();
  const downloadEvent = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export document", exact: true })
    .click();
  const download = await downloadEvent;
  const path = await download.path();
  await page.getByRole("button", { name: "New document", exact: true }).click();
  await expect(page.getByText("Your data, made visual")).toBeVisible();
  await page.getByLabel("Open document", { exact: true }).setInputFiles(path!);
  await expect(
    page.getByRole("img", { name: /bar chart: Revenue by region, 1 marks/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByLabel("Editor view")).toHaveCount(0);
  await expect(
    page.getByRole("img", { name: /Revenue by region/ }),
  ).toBeVisible();
});
test("sample integration renders and external replacement resets history", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Load example", exact: true }).click();
  await expect(
    page.getByRole("img", { name: /Revenue by month/ }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("data-wysiwyg-editor.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Select Revenue by month", exact: true })
    .click();
  await page.getByLabel("Title", { exact: true }).fill("Changed");
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "New document", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();
});
test("large source tables stay virtualized and recover from invalid schema overrides", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Upload dataset", { exact: true }).setInputFiles({
    name: "large.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "name,amount\n" +
        Array.from({ length: 100000 }, (_, i) => `item${i},${i}`).join("\n"),
    ),
  });
  await expect(page.getByRole("dialog")).toContainText("100,000 rows");
  await page
    .getByLabel("Type for name", { exact: true })
    .selectOption("number");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Cannot convert",
  );
  await page
    .getByLabel("Type for name", { exact: true })
    .selectOption("string");
  await page.getByRole("button", { name: "Add dataset", exact: true }).click();
  await page.getByRole("button", { name: /large.*rows/ }).click();
  const grid = page.getByLabel("Dataset editor");
  expect(await grid.getByRole("textbox").count()).toBeLessThan(100);
  await grid.locator(".dw-grid").evaluate((e) => {
    e.scrollTop = e.scrollHeight;
  });
  await expect(
    page.getByLabel("Row 100000 amount", { exact: true }),
  ).toBeVisible();
  expect(await grid.getByRole("textbox").count()).toBeLessThan(100);
});
test("range controls preserve focus while worker results update", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Load example", exact: true }).click();
  await expect(
    page.getByRole("img", { name: /Revenue by month/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "range filter", exact: true }).click();
  await page
    .getByLabel("Filter column", { exact: true })
    .selectOption({ label: "revenue" });
  const input = page.getByLabel("Filter minimum", { exact: true });
  await input.pressSequentially("20000", { delay: 60 });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("20000");
  await expect(
    page.getByRole("img", { name: /Revenue by month, 4 marks/ }),
  ).toBeVisible();
});

test("database queries feed local charts and reopen without a connector", async ({ page }, testInfo) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New document", exact: true }).click();
  await page.getByRole("button", { name: "Database query", exact: true }).click();
  await expect(page.getByLabel("Database schema")).toContainText("sales");
  await page.getByLabel("Database schema").locator("summary").filter({ hasText: "sales" }).click();
  await expect(page.getByLabel("Database schema")).toContainText("integer");
  await page.getByLabel("SQL", { exact: true }).fill("SELECT * FROM demo.sales");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByLabel("Dataset editor")).toContainText("3 rows");
  await expect(page.getByLabel("Dataset editor").getByRole("textbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("data-wysiwyg-query.png"), fullPage: true });
  await page.getByRole("button", { name: "＋ Derived dataset", exact: true }).click();
  await page.getByRole("button", { name: "bar", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("Query revenue");
  await expect(page.getByRole("img", { name: /bar chart: Query revenue/ })).toBeVisible();
  await page.getByRole("button", { name: "category filter", exact: true }).click();
  await page.getByLabel("Filter column", { exact: true }).selectOption({ label: "region" });
  await page.getByLabel("Filter value", { exact: true }).selectOption({ label: "North" });
  await expect(page.getByRole("img", { name: /bar chart: Query revenue, 2 marks/ })).toBeVisible();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export document", exact: true }).click();
  const path = await (await downloadEvent).path();
  await page.getByRole("button", { name: "New document", exact: true }).click();
  await page.getByLabel("Enable demo connector", { exact: true }).uncheck();
  await page.getByLabel("Open document", { exact: true }).setInputFiles(path!);
  await expect(page.getByRole("img", { name: /bar chart: Query revenue, 2 marks/ })).toBeVisible();
  await page.getByRole("button", { name: /SQL Database query 3 rows/ }).click();
  await expect(page.getByLabel("SQL", { exact: true })).toHaveValue("SELECT * FROM demo.sales");
  await expect(page.getByText(/Connection unavailable/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("img", { name: /bar chart: Query revenue, 2 marks/ })).toBeVisible();
});
