import { afterEach, expect, it, vi } from "vitest";
import { DataFrame } from "@data-wysiwyg/data";
import {
  createDocument,
  createWidget,
  evaluateWidget,
  executeDocument,
  type DashboardDocument,
} from "@data-wysiwyg/document";
import { EngineClient, transformJSONResponse } from "@data-wysiwyg/worker";
import {
  DashboardAssistant,
  createOpenRouterAdapter,
  type AssistantHost,
  type Connection,
} from "@data-wysiwyg/assistant";
vi.mock("@data-wysiwyg/worker", async (original) => ({
  ...(await original<object>()),
  transformJSONResponse: vi.fn(),
}));
afterEach(() => vi.restoreAllMocks());
const table = {
  columns: [{ id: "revenue", name: "Revenue", type: "number" as const }],
  rowIds: ["a", "b"],
  values: { revenue: [10, 20] },
};
function setup(connections?: Connection[]) {
  let document = createDocument();
  let revision = 0;
  vi.spyOn(EngineClient.prototype, "execute").mockImplementation(
    async (doc) => {
      const result = executeDocument(doc);
      return {
        datasets: Object.fromEntries(
          doc.datasets.map((d) => [
            d.id,
            {
              columns: [...(result.frames.get(d.id)?.columns ?? [])],
              length: result.frames.get(d.id)?.length ?? 0,
              error: result.errors[d.id],
            },
          ]),
        ),
        widgets: Object.fromEntries(
          doc.widgets.map((w) => [
            w.id,
            result.frames.has(w.datasetId)
              ? evaluateWidget(result.frames.get(w.datasetId)!, w, doc.widgets)
              : {
                  error: "Missing dataset",
                  rows: [],
                  columns: [],
                  total: 0,
                  sampled: false,
                },
          ]),
        ),
      };
    },
  );
  const query = vi.fn(async () => table);
  let currentConnections: readonly Connection[] = connections ?? [
    {
      kind: "sql",
      id: "sql",
      name: "SQL",
      connector: { query, discoverSchema: async () => ({ tables: [] }) },
      assistant: { readOnly: true, dialect: "SQLite" },
    },
  ];
  const host: AssistantHost = {
    getDocument: () => document,
    getRevision: () => revision,
    getConnections: () => currentConnections,
    commit: vi.fn((next, expected) => {
      if (expected !== revision) throw new Error("stale");
      document = next;
      revision++;
    }),
  };
  return {
    runtime: new DashboardAssistant(host),
    host,
    query,
    setDocument: (next: DashboardDocument) => {
      document = next;
      revision++;
    },
    setConnections: (next: Connection[]) => {
      currentConnections = next;
    },
  };
}
const signal = () => new AbortController().signal;
const sqlRequest = {
  query: { kind: "sql", connectionId: "sql", sql: "select revenue from sales" },
};
async function queryResult(runtime: DashboardAssistant) {
  return (await runtime.tool("execute_query", sqlRequest, signal())) as {
    resultId: string;
  };
}
function changes(resultId: string, revision = 0) {
  return {
    revision,
    sources: [{ id: "sales", name: "Sales", resultId }],
    widgets: [
      {
        ...createWidget("kpi", "sales"),
        id: "total",
        title: "Total",
        y: "revenue",
        aggregate: "sum",
      },
    ],
  };
}
it("executes an actual SQL connector and commits a validated dashboard with provenance", async () => {
  const { runtime, host, query } = setup();
  const { resultId } = await queryResult(runtime);
  expect(query).toHaveBeenCalledWith(sqlRequest.query.sql);
  await runtime.tool("apply_changes", changes(resultId), signal());
  expect(host.commit).toHaveBeenCalledTimes(1);
  expect(host.getDocument().datasets[0]).toMatchObject({
    data: table,
    query: { kind: "sql", lastRun: { sql: sqlRequest.query.sql } },
  });
  expect(host.getDocument().widgets[0].title).toBe("Total");
  runtime.dispose();
});
it("rejects invalid references atomically, then repairs using the original result", async () => {
  const { runtime, host, query } = setup();
  const { resultId } = await queryResult(runtime);
  const bad = changes(resultId);
  bad.widgets[0].y = "missing";
  await expect(runtime.tool("apply_changes", bad, signal())).rejects.toThrow();
  expect(host.commit).not.toHaveBeenCalled();
  await runtime.tool("apply_changes", changes(resultId), signal());
  expect(query).toHaveBeenCalledTimes(1);
  runtime.dispose();
});
it("preserves intervening edits and rejects results after connection removal", async () => {
  const { runtime, host, setDocument, setConnections } = setup();
  const { resultId } = await queryResult(runtime);
  setDocument(createDocument());
  await expect(
    runtime.tool("apply_changes", changes(resultId), signal()),
  ).rejects.toThrow("Dashboard changed");
  setConnections([]);
  await expect(
    runtime.tool("apply_changes", changes(resultId, 1), signal()),
  ).rejects.toThrow("unavailable");
  expect(host.commit).not.toHaveBeenCalled();
  runtime.dispose();
});
it.each(["graphql", "mcp"] as const)(
  "queries %s, preserves the snapshot on transform failure, and repairs without fetching",
  async (kind) => {
    const execute = vi.fn(async () => ({
      data: { sales: [] },
      content: [],
      structuredContent: { sales: [] },
    }));
    const connection: Connection =
      kind === "graphql"
        ? {
            kind,
            id: "api",
            name: "API",
            connector: { execute },
            assistant: { schema: "type Query { sales: [Int] }" },
          }
        : {
            kind,
            id: "api",
            name: "API",
            connector: { execute },
            assistant: {
              tools: [
                {
                  name: "sales",
                  description: "Sales",
                  inputSchema: { type: "object" },
                  readOnly: true,
                },
              ],
            },
          };
    const { runtime, host } = setup([connection]);
    const definition =
      kind === "graphql"
        ? { kind, connectionId: "api", query: "{ sales }", variables: "{}" }
        : { kind, connectionId: "api", tool: "sales", arguments: "{}" };
    const result = (await runtime.tool(
      "execute_query",
      { query: definition },
      signal(),
    )) as { resultId: string };
    const input = changes(result.resultId);
    vi.mocked(transformJSONResponse).mockRejectedValueOnce(
      new Error("Bad transformation"),
    );
    await expect(
      runtime.tool("apply_changes", input, signal()),
    ).rejects.toThrow("Bad transformation");
    expect(host.getDocument().datasets).toEqual([]);
    vi.mocked(transformJSONResponse).mockResolvedValueOnce(table);
    await runtime.tool(
      "apply_changes",
      {
        ...input,
        sources: [{ ...input.sources[0], transformation: "return response;" }],
      },
      signal(),
    );
    expect(execute).toHaveBeenCalledTimes(1);
    expect(host.getDocument().datasets[0]).toMatchObject({
      query: {
        kind,
        lastRun: {
          transformation: "return response;",
          fetchedAt: expect.any(String),
        },
      },
    });
    runtime.dispose();
  },
);
it("blocks non-query GraphQL and MCP tools that are not allowlisted", async () => {
  const execute = vi.fn();
  const { runtime } = setup([
    {
      kind: "graphql",
      id: "g",
      name: "G",
      connector: { execute },
      assistant: { schema: "schema" },
    },
    {
      kind: "mcp",
      id: "m",
      name: "M",
      connector: { execute },
      assistant: { tools: [] },
    },
  ]);
  await expect(
    runtime.tool(
      "execute_query",
      {
        query: {
          kind: "graphql",
          connectionId: "g",
          query: "mutation { deleteAll }",
        },
      },
      signal(),
    ),
  ).rejects.toThrow("Only GraphQL query");
  await expect(
    runtime.tool(
      "execute_query",
      { query: { kind: "mcp", connectionId: "m", tool: "deleteAll" } },
      signal(),
    ),
  ).rejects.toThrow("not authorized");
  expect(execute).not.toHaveBeenCalled();
  runtime.dispose();
});
it("stops a pending connector promptly and never stores its late response", async () => {
  let resolve!: (value: typeof table) => void;
  const { runtime, query, host } = setup();
  query.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const adapter = {
    complete: vi.fn(async () => ({
      content: "",
      toolCalls: [
        {
          id: "1",
          name: "execute_query",
          arguments: JSON.stringify(sqlRequest),
        },
      ],
    })),
  };
  const work = runtime.send("Build sales", adapter, () => {});
  await vi.waitFor(() => expect(query).toHaveBeenCalled());
  runtime.stop();
  await expect(work).rejects.toThrow("Stopped");
  resolve(table);
  await Promise.resolve();
  expect(host.commit).not.toHaveBeenCalled();
  await expect(
    runtime.tool("inspect_result", { resultId: "result-1" }, signal()),
  ).rejects.toThrow("unknown");
  runtime.dispose();
});
it("bounds repeated tool failures and keeps the next turn protocol valid", async () => {
  const { runtime } = setup();
  const adapter = {
    complete: vi.fn(async () => ({
      content: "",
      toolCalls: [{ id: "1", name: "unknown", arguments: "{}" }],
    })),
  };
  await expect(runtime.send("Build", adapter, () => {})).rejects.toThrow(
    "20-tool-call limit",
  );
  expect(adapter.complete).toHaveBeenCalledTimes(21);
  await runtime.send(
    "Continue",
    {
      complete: async ({ messages }) => {
        expect(
          messages.some((m) => m.role === "tool" || m.toolCalls?.length),
        ).toBe(false);
        return { content: "Please specify a source." };
      },
    },
    () => {},
  );
  runtime.dispose();
});
it("paginates raw results without changing their contents", async () => {
  const { runtime } = setup();
  const { resultId } = await queryResult(runtime);
  const first = (await runtime.tool(
    "inspect_result",
    { resultId, offset: 0, limit: 10 },
    signal(),
  )) as { text: string; nextOffset: number };
  const rest = (await runtime.tool(
    "inspect_result",
    { resultId, offset: first.nextOffset },
    signal(),
  )) as { text: string };
  expect(JSON.parse(first.text + rest.text)).toEqual(
    new DataFrame(table).toJSON(),
  );
  runtime.dispose();
});
it("assembles streamed OpenRouter tool arguments and sends tool results using the wire protocol", async () => {
  const events = [
    {
      choices: [
        {
          delta: {
            content: "Building ",
            tool_calls: [
              {
                index: 0,
                id: "call-1",
                function: { name: "inspect_dashboard", arguments: "{" },
              },
            ],
          },
        },
      ],
    },
    {
      choices: [
        {
          delta: {
            content: "now.",
            tool_calls: [{ index: 0, function: { arguments: "}" } }],
          },
        },
      ],
    },
  ];
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(
        events.map((e) => `data: ${JSON.stringify(e)}\r\n\r\n`).join("") +
          "data: [DONE]\n\n",
      ),
    );
  const onText = vi.fn();
  const adapter = createOpenRouterAdapter({
    apiKey: "test-key",
    model: "test/model",
  });
  const result = await adapter.complete({
    messages: [{ role: "tool", content: "{}", toolCallId: "previous" }],
    tools: [],
    signal: signal(),
    onText,
  });
  expect(result).toEqual({
    content: "Building now.",
    toolCalls: [{ id: "call-1", name: "inspect_dashboard", arguments: "{}" }],
  });
  expect(
    JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).messages[0]
      .tool_call_id,
  ).toBe("previous");
  expect(onText).toHaveBeenCalledTimes(2);
});
it("rejects truncated provider streams before any tool can be executed", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response('data: {"choices":[{"delta":{"content":"unfinished"}}]}\n\n'),
  );
  await expect(
    createOpenRouterAdapter({ apiKey: "test", model: "test" }).complete({
      messages: [],
      tools: [],
      signal: signal(),
      onText: () => {},
    }),
  ).rejects.toThrow("unexpectedly");
});

it("preserves provider continuation metadata across tool rounds without displaying it", async () => {
  const detailChunks = [
    { type: "reasoning.text", index: 0, text: "first " },
    { type: "reasoning.text", index: 0, text: "second" },
    { type: "reasoning.encrypted", id: "opaque", data: "signature" },
  ];
  const body =
    detailChunks
      .map(
        (detail) =>
          `data: ${JSON.stringify({ choices: [{ delta: { reasoning_details: [detail] } }] })}\n\n`,
      )
      .join("") +
    'data: {"choices":[{"delta":{"content":"Ready"}}]}\n\ndata: [DONE]\n\n';
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(body));
  const adapter = createOpenRouterAdapter({ apiKey: "test", model: "test" });
  const onText = vi.fn();
  const first = await adapter.complete({
    messages: [],
    tools: [],
    signal: signal(),
    onText,
  });
  expect(first.providerMetadata).toEqual({
    reasoningDetails: [
      { type: "reasoning.text", index: 0, text: "first second" },
      { type: "reasoning.encrypted", id: "opaque", data: "signature" },
    ],
  });
  expect(onText).toHaveBeenCalledExactlyOnceWith("Ready");
  await adapter.complete({
    messages: [{ role: "assistant", ...first }],
    tools: [],
    signal: signal(),
    onText: () => {},
  });
  expect(
    JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).messages[0]
      .reasoning_details,
  ).toEqual(first.providerMetadata?.reasoningDetails);
});

it("returns a non-streaming adapter's final text to the chat", async () => {
  const { runtime } = setup();
  const emit = vi.fn();
  await runtime.send(
    "What can you do?",
    { complete: async () => ({ content: "I can build dashboards." }) },
    emit,
  );
  expect(emit).toHaveBeenCalledWith({
    kind: "text",
    text: "I can build dashboards.",
  });
  runtime.dispose();
});

it("does not commit when the user edits during an async transformation", async () => {
  const execute = vi.fn(async () => ({ data: { sales: [] } }));
  const { runtime, host, setDocument } = setup([
    {
      kind: "graphql",
      id: "api",
      name: "API",
      connector: { execute },
      assistant: { schema: "type Query { sales: [Int] }" },
    },
  ]);
  const { resultId } = (await runtime.tool(
    "execute_query",
    { query: { kind: "graphql", connectionId: "api", query: "{ sales }" } },
    signal(),
  )) as { resultId: string };
  let resolve!: (value: typeof table) => void;
  vi.mocked(transformJSONResponse).mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const pending = runtime.tool("apply_changes", changes(resultId), signal());
  setDocument(createDocument());
  resolve(table);
  await expect(pending).rejects.toThrow("Dashboard changed");
  expect(host.commit).not.toHaveBeenCalled();
  runtime.dispose();
});

it("pins the requested OpenRouter model and provider without fallbacks", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(
        'data: {"choices":[{"delta":{"content":"Ready"}}]}\n\ndata: [DONE]\n\n',
      ),
    );
  const adapter = createOpenRouterAdapter({
    apiKey: "test-key",
    model: "z-ai/glm-5.3-flash",
    provider: { only: ["deepinfra/fp4"], allow_fallbacks: false },
  });
  await adapter.complete({
    messages: [],
    tools: [],
    signal: signal(),
    onText: () => {},
  });
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
    model: "z-ai/glm-5.3-flash",
    stream: true,
    provider: {
      only: ["deepinfra/fp4"],
      allow_fallbacks: false,
      require_parameters: true,
    },
  });
});

it("uses OpenRouter Auto without restricting providers or disabling fallbacks", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(
        'data: {"choices":[{"delta":{"content":"Ready"}}]}\n\ndata: [DONE]\n\n',
      ),
    );
  await createOpenRouterAdapter({
    apiKey: "test",
    model: "openrouter/auto",
  }).complete({ messages: [], tools: [], signal: signal(), onText: () => {} });
  const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
  expect(request.model).toBe("openrouter/auto");
  expect(request.provider).toEqual({ require_parameters: true });
});
