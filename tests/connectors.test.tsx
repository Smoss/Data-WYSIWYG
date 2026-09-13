// @vitest-environment jsdom
import React, { StrictMode, useLayoutEffect, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { DataFrame, type Connector, type TableData } from "@data-wysiwyg/data";
import {
  createSource,
  deserializeDocument,
  editSourceCell,
  serializeDocument,
  type DashboardDocument,
} from "@data-wysiwyg/document";
import {
  QueryDatasetEditor,
  QuerySessionContext,
  createQuerySession,
  type Connection,
} from "../packages/react/src/QueryDatasetEditor.js";
import { useDocumentHistory } from "../packages/react/src/state.js";

afterEach(cleanup);
const data = () => DataFrame.fromRecords([{ revenue: 20 }]).toJSON();
function fixture(): DashboardDocument {
  return {
    version: 1,
    datasets: [
      {
        ...createSource("Sales", data()),
        kind: "source",
        data: data(),
        query: {
          kind: "sql",
          connectionId: "db",
          sql: "SELECT revenue FROM sales",
        },
      },
    ],
    widgets: [],
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function setup(
  options: {
    connector?: Connector;
    maxRows?: number;
    initial?: DashboardDocument;
    strict?: boolean;
    standalone?: boolean;
  } = {},
) {
  const connector = options.connector ?? {
    query: vi.fn(async () => data()),
    discoverSchema: vi.fn(async () => ({
      tables: [
        {
          name: "sales",
          schema: "public",
          kind: "table" as const,
          columns: [
            {
              id: "revenue",
              name: "revenue",
              type: "number" as const,
              nullable: false,
              nativeType: "integer",
            },
          ],
        },
      ],
    })),
  };
  let latest = options.initial ?? fixture();
  const id = latest.datasets[0].id;
  let replace!: React.Dispatch<React.SetStateAction<DashboardDocument>>;
  let setConnections!: React.Dispatch<
    React.SetStateAction<readonly Connection[]>
  >;
  let setLimit!: (limit: number | undefined) => void;
  let setVisible!: (visible: boolean) => void;
  function Host() {
    const [value, setValue] = useState(latest);
    const [maxRows, updateLimit] = useState(options.maxRows);
    const [visible, updateVisible] = useState(true);
    setLimit = updateLimit;
    setVisible = updateVisible;
    const [connections, updateConnections] = useState<readonly Connection[]>([
      { kind: "sql", id: "db", name: "Database", connector },
    ]);
    const history = useDocumentHistory(value, setValue);
    const [session] = useState(createQuerySession);
    useLayoutEffect(() => {
      if (session.generation !== history.session) {
        session.generation = history.session;
        session.notify();
      }
    }, [session, history.session]);
    latest = value;
    replace = setValue;
    setConnections = updateConnections;
    return (
      <QuerySessionContext.Provider value={options.standalone ? null : session}>
        <button onClick={history.undo}>Undo</button>
        <button onClick={history.redo}>Redo</button>
        <button
          onClick={() =>
            history.commit({
              ...value,
              datasets: value.datasets.map((d) => ({ ...d, name: "Renamed" })),
            })
          }
        >
          Rename
        </button>
        {visible && (
          <QueryDatasetEditor
            value={value}
            onChange={history.commit}
            datasetId={id}
            connections={connections}
            executionOptions={{ maxRows }}
          />
        )}
      </QuerySessionContext.Provider>
    );
  }
  const rendered = render(
    options.strict ? (
      <StrictMode>
        <Host />
      </StrictMode>
    ) : (
      <Host />
    ),
  );
  return {
    connector,
    limit: (limit: number | undefined) => act(() => setLimit(limit)),
    visible: (visible: boolean) => act(() => setVisible(visible)),
    latest: () => latest,
    source: () => {
      const ds = latest.datasets[0];
      if (ds.kind !== "source") throw new Error("Expected source");
      if (ds.query?.kind !== "sql") throw new Error("Expected SQL query");
      return { ...ds, query: ds.query };
    },
    replace: (value: DashboardDocument) => act(() => replace(value)),
    connections: (value: readonly Connection[]) =>
      act(() => setConnections(value)),
    ...rendered,
  };
}
const run = () => fireEvent.click(screen.getByRole("button", { name: "Run" }));
const edit = (sql: string) => {
  fireEvent.change(screen.getByLabelText("SQL"), { target: { value: sql } });
  fireEvent.blur(screen.getByLabelText("SQL"));
};

it("round trips query drafts and snapshots while loading ordinary v1 documents", () => {
  const doc = fixture();
  const ds = doc.datasets[0];
  if (ds.kind !== "source") throw new Error();
  ds.query!.lastRun = {
    kind: "sql",
    connectionId: "db",
    sql: "SELECT old FROM sales",
    completedAt: "2026-09-12T12:00:00.000Z",
  };
  expect(deserializeDocument(serializeDocument(doc))).toEqual(doc);
  expect(() => editSourceCell(doc, ds.id, ds.data.rowIds[0], "c0", 42)).toThrow(
    "read only",
  );
  delete ds.query;
  expect(deserializeDocument(serializeDocument(doc))).toEqual(doc);
  expect(editSourceCell(doc, ds.id, ds.data.rowIds[0], "c0", 42)).not.toEqual(
    doc,
  );
});
it("discovers schema without running SQL and searches columns", async () => {
  const host = setup();
  expect(await screen.findByText("sales")).toBeTruthy();
  expect(screen.getByText("public")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search tables and columns"), {
    target: { value: "revenue" },
  });
  expect(screen.getByText("sales")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search tables and columns"), {
    target: { value: "missing" },
  });
  expect(screen.getByText("No matching tables or columns.")).toBeTruthy();
  expect(host.connector.query).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Refresh schema" }));
  await waitFor(() =>
    expect(host.connector.discoverSchema).toHaveBeenCalledTimes(2),
  );
});
it("saves drafts separately, sends exact SQL, refreshes, and undoes without executing", async () => {
  const host = setup();
  edit("  SELECT revenue FROM sales;\n");
  expect(host.source().query!.sql).toBe("  SELECT revenue FROM sales;\n");
  expect(host.source().query!.lastRun).toBeUndefined();
  run();
  await screen.findByRole("button", { name: "Refresh" });
  expect(host.connector.query).toHaveBeenCalledWith(
    "  SELECT revenue FROM sales;\n",
  );
  expect(host.source().query!.lastRun!.sql).toBe(host.source().query!.sql);
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(host.source().query!.lastRun).toBeUndefined();
  fireEvent.click(screen.getByRole("button", { name: "Redo" }));
  expect(host.source().query!.lastRun).toBeDefined();
  expect(host.connector.query).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(host.connector.query).toHaveBeenCalledTimes(2));
});
it("accepts an empty result with its column schema", async () => {
  const empty = { columns: data().columns, rowIds: [], values: { c0: [] } };
  const host = setup({
    connector: {
      query: async () => empty,
      discoverSchema: async () => ({ tables: [] }),
    },
  });
  run();
  await screen.findByRole("button", { name: "Refresh" });
  expect(host.source().data).toEqual(empty);
});
it.each(["query error", "invalid", "oversized"])(
  "retains the successful snapshot after %s",
  async (kind) => {
    const host = setup({
      maxRows: 1,
      connector: {
        discoverSchema: async () => ({ tables: [] }),
        query: async () => {
          if (kind === "query error") throw new Error("Query failed");
          if (kind === "invalid") return { ...data(), values: {} };
          return DataFrame.fromRecords([
            { revenue: 1 },
            { revenue: 2 },
          ]).toJSON();
        },
      },
    });
    const original = host.source().data;
    run();
    await screen.findByRole("alert");
    expect(host.source().data).toBe(original);
    expect(host.source().query!.lastRun).toBeUndefined();
  },
);
it("allows SQL execution after discovery failure and retries discovery", async () => {
  const discoverSchema = vi
    .fn()
    .mockRejectedValueOnce(new Error("Schema unavailable"))
    .mockResolvedValue({ tables: [] });
  setup({ connector: { query: async () => data(), discoverSchema } });
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    expect.stringContaining("Schema unavailable"),
  );
  run();
  await screen.findByRole("button", { name: "Refresh" });
  fireEvent.click(screen.getByRole("button", { name: "Refresh schema" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
it.each(["draft", "replacement", "deletion", "connector", "undo", "unmount"])(
  "discards late results after %s",
  async (change) => {
    const job = deferred<TableData>();
    const host = setup({
      connector: {
        query: () => job.promise,
        discoverSchema: async () => ({ tables: [] }),
      },
    });
    const original = host.source().data;
    edit("SELECT revenue FROM sales LIMIT 10");
    run();
    if (change === "draft") edit("SELECT different FROM sales");
    if (change === "replacement") host.replace({ ...host.latest() });
    if (change === "deletion") host.replace({ ...host.latest(), datasets: [] });
    if (change === "connector")
      host.connections([
        {
          kind: "sql",
          id: "db",
          name: "Replaced",
          connector: {
            query: async () => data(),
            discoverSchema: async () => ({ tables: [] }),
          },
        },
      ]);
    if (change === "undo")
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    if (change === "unmount") host.unmount();
    await act(async () =>
      job.resolve(DataFrame.fromRecords([{ revenue: 99 }]).toJSON()),
    );
    if (change === "deletion") expect(host.latest().datasets).toHaveLength(0);
    else expect(host.source().data).toBe(original);
  },
);
it("merges results into the latest document without overwriting unrelated changes", async () => {
  const job = deferred<TableData>();
  const host = setup({
    connector: {
      query: () => job.promise,
      discoverSchema: async () => ({ tables: [] }),
    },
  });
  run();
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));
  await act(async () => job.resolve(data()));
  expect(host.source().name).toBe("Renamed");
  expect(host.source().query!.lastRun).toBeDefined();
});
it("prevents overlapping runs even after a draft change", async () => {
  const job = deferred<TableData>();
  const query = vi.fn(() => job.promise);
  setup({ connector: { query, discoverSchema: async () => ({ tables: [] }) } });
  run();
  edit("SELECT other FROM sales");
  expect(screen.getByRole("button", { name: "Running…" })).toHaveProperty(
    "disabled",
    true,
  );
  expect(query).toHaveBeenCalledTimes(1);
  await act(async () => job.resolve(data()));
  expect(screen.getByRole("button", { name: "Run" })).toHaveProperty(
    "disabled",
    false,
  );
});
it("reports schema changes and missing connections without removing saved data", async () => {
  const host = setup({
    connector: {
      query: async () =>
        DataFrame.fromRecords([{ revenue: "twenty" }]).toJSON(),
      discoverSchema: async () => ({ tables: [] }),
    },
  });
  run();
  expect(
    await screen.findByText(/Output schema changed: revenue/),
  ).toBeTruthy();
  host.connections([]);
  expect(screen.getByText(/Connection unavailable/)).toBeTruthy();
  expect(host.source().data.values.c0).toEqual(["twenty"]);
});
it("rejects duplicate connection IDs", async () => {
  const host = setup();
  host.connections([
    { kind: "sql", id: "db", name: "A", connector: host.connector },
    { kind: "sql", id: "db", name: "B", connector: host.connector },
  ]);
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "Connections must have unique, non-empty IDs.",
  );
  expect(screen.getByRole("button", { name: "Run" })).toHaveProperty(
    "disabled",
    true,
  );
});

it("routes SQL connections in a mixed host without restarting discovery", async () => {
  const host = setup();
  await screen.findByText("sales");
  const execute = vi.fn();
  host.connections([
    { kind: "graphql", id: "gql", name: "GraphQL", connector: { execute } },
    { kind: "sql", id: "db", name: "Database", connector: host.connector },
  ]);
  expect(screen.queryByRole("option", { name: "GraphQL" })).toBeNull();
  expect(screen.getByRole("option", { name: "Database" })).toBeTruthy();
  run();
  await screen.findByText(/Last successful run/);
  expect(host.connector.query).toHaveBeenCalledWith(
    "SELECT revenue FROM sales",
  );
  expect(host.connector.discoverSchema).toHaveBeenCalledTimes(1);
  expect(execute).not.toHaveBeenCalled();
});

it("rejects duplicate IDs across SQL and GraphQL connections", async () => {
  const host = setup();
  host.connections([
    { kind: "sql", id: "db", name: "Database", connector: host.connector },
    {
      kind: "graphql",
      id: "db",
      name: "GraphQL",
      connector: { execute: vi.fn() },
    },
  ]);
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "Connections must have unique, non-empty IDs.",
  );
  expect(screen.getByRole("button", { name: "Run" })).toHaveProperty(
    "disabled",
    true,
  );
});

it("ignores stale discovery and caches the schema across connection switches", async () => {
  const first = deferred<{ tables: [] }>();
  const discoverA = vi.fn(() => first.promise);
  const discoverB = vi.fn(async () => ({
    tables: [{ name: "other", kind: "view" as const, columns: [] }],
  }));
  const host = setup({
    connector: { query: async () => data(), discoverSchema: discoverA },
  });
  await waitFor(() => expect(discoverA).toHaveBeenCalledTimes(1));
  const connections: Connection[] = [
    { kind: "sql", id: "db", name: "Database", connector: host.connector },
    {
      kind: "sql",
      id: "b",
      name: "Other",
      connector: { query: async () => data(), discoverSchema: discoverB },
    },
  ];
  host.connections(connections);
  fireEvent.change(screen.getByLabelText("Connection"), {
    target: { value: "b" },
  });
  expect(await screen.findByText("other")).toBeTruthy();
  await act(async () => first.resolve({ tables: [] }));
  expect(screen.getByText("other")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Connection"), {
    target: { value: "db" },
  });
  await screen.findByText("No matching tables or columns.");
  expect(discoverA).toHaveBeenCalledTimes(1);
  expect(discoverB).toHaveBeenCalledTimes(1);
});

it("keeps compatible output IDs bound to downstream transformations after refresh", async () => {
  const { executeDocument } = await import("@data-wysiwyg/document");
  const initial = fixture();
  initial.datasets.push({
    id: "derived",
    name: "Selected",
    kind: "derived",
    sourceId: initial.datasets[0].id,
    steps: [{ id: "select", kind: "select", columns: ["c0"] }],
  });
  const query = vi
    .fn()
    .mockResolvedValueOnce(DataFrame.fromRecords([{ revenue: 99 }]).toJSON())
    .mockResolvedValueOnce({ columns: [], rowIds: [], values: {} });
  const host = setup({
    initial,
    connector: { query, discoverSchema: async () => ({ tables: [] }) },
  });
  run();
  await screen.findByRole("button", { name: "Refresh" });
  expect(
    executeDocument(host.latest()).frames.get("derived")!.records(),
  ).toEqual([{ revenue: 99 }]);
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText(/Output schema changed/);
  expect(executeDocument(host.latest()).errors.derived).toContain(
    "Unknown column",
  );
});

it("uses local frames for chart and filter edits and renders the viewer without connector calls", async () => {
  const { EngineClient } = await import("@data-wysiwyg/worker");
  const { executeDocument, evaluateWidget, createWidget } =
    await import("@data-wysiwyg/document");
  const { DashboardEditor, DashboardViewer } =
    await import("@data-wysiwyg/react");
  // Replace only the worker transport; execute actual dataframe and widget logic.
  const execution = vi
    .spyOn(EngineClient.prototype, "execute")
    .mockImplementation(async (document) => {
      const { frames } = executeDocument(document);
      return {
        datasets: Object.fromEntries(
          [...frames].map(([id, frame]) => [
            id,
            { columns: [...frame.columns], length: frame.length },
          ]),
        ),
        widgets: Object.fromEntries(
          document.widgets.map((widget) => [
            widget.id,
            evaluateWidget(
              frames.get(widget.datasetId)!,
              widget,
              document.widgets,
            ),
          ]),
        ),
      };
    });
  try {
    const initial = fixture();
    const id = initial.datasets[0].id;
    initial.widgets = [
      {
        ...createWidget("kpi", id),
        title: "Revenue total",
        y: "c0",
        aggregate: "sum",
      },
      {
        ...createWidget("range-filter", id),
        title: "Revenue range",
        filter: { column: "c0" },
      },
    ];
    const query = vi.fn(async () => data());
    const discoverSchema = vi.fn(async () => ({ tables: [] }));
    const connections: Connection[] = [
      {
        kind: "sql",
        id: "db",
        name: "Database",
        connector: { query, discoverSchema },
      },
    ];
    let current = initial;
    function Host() {
      const [value, onChange] = useState(initial);
      current = value;
      return (
        <DashboardEditor
          value={value}
          onChange={onChange}
          connections={connections}
        />
      );
    }
    const host = render(<Host />);
    await screen.findByLabelText("Revenue range minimum");
    fireEvent.change(screen.getByLabelText("Revenue range minimum"), {
      target: { value: "21" },
    });
    await waitFor(() => expect(current.widgets[1].filter?.min).toBe(21));
    fireEvent.click(
      screen.getByRole("button", { name: "Select Revenue total" }),
    );
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Renamed total" },
    });
    await waitFor(() => expect(current.widgets[0].title).toBe("Renamed total"));
    host.unmount();
    render(<DashboardViewer value={current} />);
    await screen.findByLabelText("Revenue range minimum");
    expect(query).not.toHaveBeenCalled();
    expect(discoverSchema).not.toHaveBeenCalled();
  } finally {
    execution.mockRestore();
  }
});

it("commits SQL immediately and restores an external document replacement", () => {
  const host = setup();
  const original = host.latest();
  fireEvent.change(screen.getByLabelText("SQL"), {
    target: { value: "unsaved SQL" },
  });
  expect(host.source().query!.sql).toBe("unsaved SQL");
  expect(host.connector.query).not.toHaveBeenCalled();
  host.replace({ ...original });
  expect(screen.getByLabelText("SQL")).toHaveProperty(
    "value",
    "SELECT revenue FROM sales",
  );
});

it("creates a query source from the dashboard toolbar independently of derived datasets", async () => {
  const { DashboardEditor } =
    await import("../packages/react/src/DashboardEditor.js");
  const change = vi.fn();
  const connector: Connector = {
    query: vi.fn(async () => data()),
    discoverSchema: vi.fn(async () => ({ tables: [] })),
  };
  const value: DashboardDocument = { version: 1, datasets: [], widgets: [] };
  render(
    <DashboardEditor
      value={value}
      onChange={change}
      connections={[{ kind: "sql", id: "db", name: "Database", connector }]}
      workerFactory={() =>
        ({ postMessage: vi.fn(), terminate: vi.fn() }) as unknown as Worker
      }
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Database query" }));
  expect(change.mock.calls[0][0].datasets[0]).toMatchObject({
    kind: "source",
    name: "Database query",
    data: { columns: [], values: {}, rowIds: [] },
    query: { kind: "sql", connectionId: "db", sql: "" },
  });
});

it.each([false, true])(
  "uses the latest row limit for in-flight results (standalone=%s)",
  async (standalone) => {
    const job = deferred<TableData>();
    const initial = fixture();
    const source = initial.datasets[0];
    if (source.kind !== "source") throw new Error();
    if (source.query?.kind === "graphql")
      throw new Error("Expected SQL fixture");
    source.query!.lastRun = {
      kind: "sql",
      connectionId: "db",
      sql: source.query!.sql,
      completedAt: "2026-09-12T12:00:00.000Z",
    };
    const host = setup({
      initial,
      standalone,
      maxRows: 10,
      connector: {
        query: () => job.promise,
        discoverSchema: async () => ({ tables: [] }),
      },
    });
    const previous = host.source();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    host.limit(1);
    await act(async () =>
      job.resolve(
        DataFrame.fromRecords([{ revenue: 1 }, { revenue: 2 }]).toJSON(),
      ),
    );
    expect(screen.getByRole("alert").textContent).toContain("exceeds 1 rows");
    expect(host.source().data).toBe(previous.data);
    expect(host.source().query!.lastRun).toBe(previous.query!.lastRun);
  },
);
it.each([10, undefined])(
  "accepts in-flight results when the host raises the limit to %s",
  async (limit) => {
    const job = deferred<TableData>();
    const host = setup({
      maxRows: 1,
      connector: {
        query: () => job.promise,
        discoverSchema: async () => ({ tables: [] }),
      },
    });
    run();
    host.limit(limit);
    await act(async () =>
      job.resolve(
        DataFrame.fromRecords([{ revenue: 1 }, { revenue: 2 }]).toJSON(),
      ),
    );
    expect(host.source().data.rowIds).toHaveLength(2);
    expect(host.source().query!.lastRun).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  },
);
it("runs the immediately saved draft without a blur event", async () => {
  const host = setup();
  fireEvent.change(screen.getByLabelText("SQL"), {
    target: { value: "SELECT next FROM sales" },
  });
  expect(host.source().query!.sql).toBe("SELECT next FROM sales");
  run();
  await screen.findByRole("button", { name: "Refresh" });
  expect(host.connector.query).toHaveBeenCalledWith("SELECT next FROM sales");
  expect(host.source().query!.lastRun!.sql).toBe("SELECT next FROM sales");
});
it.each([false, true])(
  "resets draft and discards execution on replacement in Strict Mode (standalone=%s)",
  async (standalone) => {
    const job = deferred<TableData>();
    const host = setup({
      strict: true,
      standalone,
      connector: {
        query: () => job.promise,
        discoverSchema: async () => ({ tables: [] }),
      },
    });
    const original = host.source().data;
    run();
    host.replace({ ...host.latest() });
    await act(async () => job.resolve(data()));
    expect(host.source().data).toBe(original);
    expect(host.source().query!.lastRun).toBeUndefined();
    const beforeEdit = host.latest();
    fireEvent.change(screen.getByLabelText("SQL"), {
      target: { value: "unsaved" },
    });
    host.replace({ ...beforeEdit });
    expect(screen.getByLabelText("SQL")).toHaveProperty(
      "value",
      "SELECT revenue FROM sales",
    );
  },
);
it("keeps one request per dataset across Strict Mode remounts", async () => {
  const job = deferred<TableData>();
  const query = vi
    .fn()
    .mockReturnValueOnce(job.promise)
    .mockResolvedValue(data());
  const discoverSchema = vi.fn(async () => ({ tables: [] }));
  const host = setup({ strict: true, connector: { query, discoverSchema } });
  await waitFor(() => expect(discoverSchema).toHaveBeenCalledTimes(1));
  const original = host.source().data;
  run();
  host.visible(false);
  host.visible(true);
  expect(screen.getByRole("button", { name: "Running…" })).toHaveProperty(
    "disabled",
    true,
  );
  expect(query).toHaveBeenCalledTimes(1);
  await act(async () => job.resolve(data()));
  expect(host.source().data).toBe(original);
  expect(host.source().query!.lastRun).toBeUndefined();
  run();
  await screen.findByRole("button", { name: "Refresh" });
  expect(query).toHaveBeenCalledTimes(2);
  expect(discoverSchema).toHaveBeenCalledTimes(1);
});
it("discards query and discovery responses from a replaced connector in Strict Mode", async () => {
  const job = deferred<TableData>();
  const schema = deferred<{ tables: [] }>();
  const discoverSchema = vi.fn(() => schema.promise);
  const host = setup({
    strict: true,
    connector: { query: () => job.promise, discoverSchema },
  });
  await waitFor(() => expect(discoverSchema).toHaveBeenCalledTimes(1));
  const original = host.source().data;
  run();
  const replacement = {
    query: vi.fn(async () => data()),
    discoverSchema: vi.fn(async () => ({
      tables: [{ name: "replacement", kind: "table" as const, columns: [] }],
    })),
  };
  host.connections([
    { kind: "sql", id: "db", name: "New database", connector: replacement },
  ]);
  await screen.findByText("replacement");
  await act(async () => {
    job.resolve(data());
    schema.resolve({ tables: [] });
  });
  expect(screen.getByText("replacement")).toBeTruthy();
  expect(host.source().data).toBe(original);
  expect(host.source().query!.lastRun).toBeUndefined();
  run();
  await screen.findByRole("button", { name: "Refresh" });
  expect(replacement.query).toHaveBeenCalledTimes(1);
});

it("preserves SQL and search while schema refresh completes", async () => {
  const refresh = deferred<{ tables: [] }>();
  const discoverSchema = vi
    .fn()
    .mockResolvedValueOnce({ tables: [] })
    .mockReturnValueOnce(refresh.promise);
  const host = setup({
    connector: { query: vi.fn(async () => data()), discoverSchema },
  });
  await screen.findByText("No matching tables or columns.");
  fireEvent.change(screen.getByLabelText("SQL"), {
    target: { value: "SELECT edited FROM sales" },
  });
  fireEvent.change(screen.getByLabelText("Search tables and columns"), {
    target: { value: "revenue" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Refresh schema" }));
  expect(screen.getByText("Loading schema…")).toBeTruthy();
  await act(async () => refresh.resolve({ tables: [] }));
  expect(screen.getByLabelText("SQL")).toHaveProperty(
    "value",
    "SELECT edited FROM sales",
  );
  expect(screen.getByLabelText("Search tables and columns")).toHaveProperty(
    "value",
    "revenue",
  );
  expect(host.connector.query).not.toHaveBeenCalled();
});
it("clears query feedback on SQL edits while retaining a schema failure", async () => {
  const host = setup({
    connector: {
      query: vi.fn(async () => {
        throw new Error("Execution failed");
      }),
      discoverSchema: async () => {
        throw new Error("Discovery failed");
      },
    },
  });
  await screen.findByText(/Discovery failed/);
  run();
  await screen.findByText("Execution failed");
  fireEvent.change(screen.getByLabelText("SQL"), {
    target: { value: "SELECT retry FROM sales" },
  });
  expect(screen.queryByText("Execution failed")).toBeNull();
  expect(screen.getByText(/Discovery failed/)).toBeTruthy();
  expect(screen.getByLabelText("SQL")).toHaveProperty(
    "value",
    "SELECT retry FROM sales",
  );
  expect(host.connector.query).toHaveBeenCalledTimes(1);
});
