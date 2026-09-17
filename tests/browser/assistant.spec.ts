import { test, expect, type Page } from "@playwright/test";

function widget(title = "AI revenue") {
  return {
    id: "ai-total",
    type: "kpi",
    title,
    datasetId: "ai-sales",
    y: "revenue",
    aggregate: "sum",
    color: "#0d9488",
    legend: false,
    xLabel: "",
    yLabel: "",
    layout: { x: 0, y: 0, w: 4, h: 4 },
  };
}
async function connect(page: Page) {
  await page.route("https://openrouter.ai/api/v1/models", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "test/tools",
            name: "Test tools",
            supported_parameters: ["tools"],
          },
          {
            id: "test/no-tools",
            name: "Not tool capable",
            supported_parameters: [],
          },
        ],
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "New document", exact: true }).click();
  await page
    .getByText("AI assistant · Connect OpenRouter", { exact: true })
    .click();
  await page.getByLabel("OpenRouter API key").fill("test-browser-key");
  await expect(page.getByLabel("AI model")).toHaveValue("test/tools");
  await page
    .getByRole("button", { name: "Connect assistant", exact: true })
    .click();
}
for (const protocol of ["sql", "graphql", "mcp", "catalog"] as const) {
  test(`assistant queries ${protocol}, builds, refines and undoes a dashboard`, async ({
    page,
  }) => {
    page.on("dialog", (dialog) => dialog.accept());
    let revision = 0,
      step = 0,
      resultId = "",
      refine = false;
    const query =
      protocol === "sql"
        ? { kind: "sql", connectionId: "demo", sql: "SELECT * FROM demo.sales" }
        : protocol === "mcp"
          ? {
              kind: "mcp",
              connectionId: "demo-mcp",
              tool: "sales",
              arguments: "{}",
            }
          : {
              kind: "graphql",
              connectionId:
                protocol === "catalog" ? "product-catalog" : "demo-graphql",
              query:
                protocol === "catalog"
                  ? "{ sales { id quantity unitPrice } }"
                  : "{ sales { id region revenue } }",
              variables: "{}",
            };
    const transformation = `const rows = ${protocol === "mcp" ? "response.structuredContent.sales" : "response.data.sales"}; return { columns: [{id:'revenue',name:'Revenue',type:'number'},{id:'category',name:'Category',type:'string'}], rowIds: rows.map(r=>r.id), values: { category: rows.map(r=>r.region || r.id), revenue: rows.map(r=>${protocol === "catalog" ? "r.quantity * r.unitPrice" : "r.revenue"}) } };`;
    await page.route(
      "https://openrouter.ai/api/v1/chat/completions",
      async (route) => {
        const request = route.request().postDataJSON();
        const last = request.messages.at(-1);
        const result =
          last.role === "tool" ? JSON.parse(last.content) : undefined;
        if (last.role === "user") {
          step = 0;
          refine = last.content.includes("Rename");
        }
        if (result?.revision !== undefined) revision = result.revision;
        if (result?.resultId) resultId = result.resultId;
        expect(result?.error).toBeUndefined();
        const operations = refine
          ? [
              { name: "inspect_dashboard", args: {} },
              {
                name: "apply_changes",
                args: { revision, widgets: [widget("Updated revenue")] },
              },
            ]
          : [
              { name: "inspect_dashboard", args: {} },
              {
                name: "discover_source",
                args: { connectionId: query.connectionId },
              },
              { name: "execute_query", args: { query } },
              {
                name: "apply_changes",
                args: {
                  revision,
                  sources: [
                    {
                      id: "ai-sales",
                      name: "AI sales",
                      resultId,
                      ...(protocol === "sql" ? {} : { transformation }),
                    },
                  ],
                  derived: [
                    {
                      id: "ai-sorted",
                      name: "Revenue sorted",
                      kind: "derived",
                      sourceId: "ai-sales",
                      steps: [
                        {
                          id: "sort",
                          kind: "sort",
                          column: "revenue",
                          descending: true,
                        },
                      ],
                    },
                  ],
                  widgets: [
                    widget(),
                    {
                      ...widget("Revenue breakdown"),
                      id: "ai-bar",
                      type: "bar",
                      x: protocol === "sql" ? "region" : "category",
                      layout: { x: 0, y: 4, w: 8, h: 5 },
                    },
                    {
                      ...widget("Sales rows"),
                      id: "ai-table",
                      type: "table",
                      datasetId: "ai-sorted",
                      layout: { x: 8, y: 0, w: 4, h: 9 },
                    },
                    {
                      ...widget("Filter category"),
                      id: "ai-filter",
                      type: "category-filter",
                      filter: {
                        column: protocol === "sql" ? "region" : "category",
                      },
                      layout: { x: 4, y: 0, w: 4, h: 4 },
                    },
                  ],
                },
              },
            ];
        const operation = operations[step++];
        const delta = operation
          ? {
              tool_calls: [
                {
                  index: 0,
                  id: `call-${step}`,
                  type: "function",
                  function: {
                    name: operation.name,
                    arguments: JSON.stringify(operation.args),
                  },
                },
              ],
            }
          : { content: "Dashboard updated with real source data." };
        await route.fulfill({
          contentType: "text/event-stream",
          body: `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`,
        });
      },
    );
    await connect(page);
    const assistant = page.getByRole("complementary", {
      name: "Dashboard assistant",
    });
    await assistant
      .getByLabel("Message", { exact: true })
      .fill("Build a revenue dashboard");
    await assistant.getByRole("button", { name: "Send", exact: true }).click();
    await expect(assistant.getByRole("status")).toHaveText(
      "Finished. Changes remain editable and undoable.",
    );
    await expect(page.locator(".dw-canvas")).toContainText("AI revenue");
    await expect(page.locator(".dw-canvas")).toContainText(
      protocol === "catalog" ? "3,737" : "260",
    );
    await assistant
      .getByLabel("Message", { exact: true })
      .fill("Rename the KPI to Updated revenue");
    await assistant.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.locator(".dw-canvas")).toContainText("Updated revenue");
    await expect(
      assistant.getByRole("button", { name: "Send", exact: true }),
    ).toBeDisabled();
    await expect(assistant.getByRole("status")).toHaveText(
      "Finished. Changes remain editable and undoable.",
    );
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.locator(".dw-canvas")).toContainText("AI revenue");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.locator(".dw-canvas")).not.toContainText("AI revenue");
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(page.locator(".dw-canvas")).toContainText("AI revenue");
    expect(
      await page.evaluate(
        () => JSON.stringify(localStorage) + JSON.stringify(sessionStorage),
      ),
    ).not.toContain("test-browser-key");
    await page.screenshot({
      path: `test-results/assistant-${protocol}.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "New document", exact: true })
      .click();
    await expect(assistant.getByRole("log")).toBeEmpty();
    await page
      .getByRole("button", { name: "Disconnect assistant", exact: true })
      .click();
    await expect(assistant).toHaveCount(0);
  });
}

test("assistant asks questions, reports provider failures, and stops without late edits", async ({
  page,
}) => {
  let release: (() => void) | undefined;
  let started: (() => void) | undefined;
  const startedPromise = new Promise<void>((resolve) => {
    started = resolve;
  });
  await page.route(
    "https://openrouter.ai/api/v1/chat/completions",
    async (route) => {
      const prompt = route.request().postDataJSON().messages.at(-1).content;
      if (prompt === "Fail") {
        await route.fulfill({
          status: 401,
          json: { error: { message: "Unauthorized" } },
        });
        return;
      }
      if (prompt === "Wait") {
        started?.();
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      await route
        .fulfill({
          contentType: "text/event-stream",
          body: 'data: {"choices":[{"delta":{"content":"Should revenue include refunds?"}}]}\n\ndata: [DONE]\n\n',
        })
        .catch(() => {});
    },
  );
  await connect(page);
  const assistant = page.getByRole("complementary", {
    name: "Dashboard assistant",
  });
  const message = assistant.getByLabel("Message", { exact: true });
  await message.fill("Clarify");
  await assistant.getByRole("button", { name: "Send", exact: true }).click();
  await expect(assistant.getByRole("log")).toContainText(
    "Should revenue include refunds?",
  );
  await message.fill("Fail");
  await assistant.getByRole("button", { name: "Send", exact: true }).click();
  await expect(assistant.getByRole("alert")).toContainText("401");
  await expect(
    assistant.getByRole("button", { name: "Retry", exact: true }),
  ).toBeVisible();
  await message.fill("Wait");
  await assistant.getByRole("button", { name: "Send", exact: true }).click();
  await startedPromise;
  await assistant.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(assistant.getByRole("alert")).toContainText(
    "Stopped. No dashboard changes",
  );
  release?.();
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();
  await page.reload();
  await expect(
    page.getByRole("complementary", { name: "Dashboard assistant" }),
  ).toHaveCount(0);
  await page
    .getByText("AI assistant · Connect OpenRouter", { exact: true })
    .click();
  await expect(page.getByLabel("OpenRouter API key")).toHaveValue("");
});
