// @vitest-environment jsdom
import React, { StrictMode, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  QueryDatasetEditor,
  createQuerySession,
  QuerySessionContext,
  type Connection,
} from "../packages/react/src/QueryDatasetEditor.js";
import { reconcileGraphQLCache } from "../packages/react/src/queryState.js";
import { transformGraphQLResponse } from "@data-wysiwyg/worker";
import type { DashboardDocument } from "@data-wysiwyg/document";
import { executeDocument } from "@data-wysiwyg/document";
import type { GraphQLResponse, TableData } from "@data-wysiwyg/data";
import { graphqlDocument, graphqlDefinition } from "./fixtures/graphql.js";
vi.mock("@data-wysiwyg/worker", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  transformGraphQLResponse: vi.fn(),
}));
const transform = vi.mocked(transformGraphQLResponse);
const table: TableData = {
  columns: [{ id: "id", name: "ID", type: "string" }],
  rowIds: ["row"],
  values: { id: ["sale"] },
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { resolve, promise };
}
function setup(
  execute = vi.fn(async (): Promise<GraphQLResponse> => ({
    data: { sales: [{ id: "sale" }] },
  })),
) {
  transform.mockResolvedValue(table);
  let current = graphqlDocument();
  if (current.datasets[0].kind === "source")
    current.datasets[0].query = { ...graphqlDefinition };
  current.datasets.push({
    id: "derived",
    name: "Selected",
    kind: "derived",
    sourceId: "graphql",
    steps: [{ id: "select", kind: "select", columns: ["id"] }],
  });
  let replace!: (doc: DashboardDocument) => void;
  let changeConnections!: (connections: Connection[]) => void;
  let visible!: (value: boolean) => void;
  let limit!: (value: number) => void;
  const connector = { execute };
  function Host() {
    const [value, setValue] = useState(current);
    const [connections, setConnections] = useState<Connection[]>([
      { kind: "graphql", id: "gql", name: "GraphQL", connector },
      {
        kind: "sql",
        id: "sql",
        name: "SQL",
        connector: { query: vi.fn(), discoverSchema: vi.fn() },
      },
    ]);
    const [show, setShow] = useState(true);
    const [maxRows, setLimit] = useState(100);
    current = value;
    replace = setValue;
    changeConnections = setConnections;
    visible = setShow;
    limit = setLimit;
    return show ? (
      <QueryDatasetEditor
        value={value}
        onChange={setValue}
        datasetId="graphql"
        connections={connections}
        executionOptions={{ maxRows }}
      />
    ) : null;
  }
  render(
    <StrictMode>
      <Host />
    </StrictMode>,
  );
  return {
    execute,
    connector,
    latest: () => current,
    replace: (doc: DashboardDocument) => act(() => replace(doc)),
    connections: (c: Connection[]) => act(() => changeConnections(c)),
    visible: (v: boolean) => act(() => visible(v)),
    limit: (n: number) => act(() => limit(n)),
  };
}
const edit = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { exact: true }), {
    target: { value },
  });
const clickRun = () =>
  fireEvent.click(screen.getByRole("button", { name: /^(Run|Refresh)$/ }));
const done = () =>
  waitFor(() =>
    expect(screen.getByRole("button", { name: "Refresh" })).toHaveProperty(
      "disabled",
      false,
    ),
  );
it("fetches once, reapplies saved code, preserves fetch provenance and updates downstream tables", async () => {
  const host = setup();
  expect(screen.queryByRole("option", { name: "SQL" })).toBeNull();
  expect(host.execute).not.toHaveBeenCalled();
  clickRun();
  await done();
  const first = host.latest().datasets[0];
  if (first.kind !== "source" || first.query?.kind !== "graphql") throw Error();
  expect(
    executeDocument(host.latest()).frames.get("derived")!.records(),
  ).toEqual([{ ID: "sale" }]);
  edit("JavaScript transformation", "return edited;");
  transform.mockResolvedValueOnce({ ...table, values: { id: ["edited"] } });
  fireEvent.click(screen.getByRole("button", { name: "Apply transformation" }));
  await done();
  expect(host.execute).toHaveBeenCalledTimes(1);
  expect(transform).toHaveBeenLastCalledWith(
    "return edited;",
    '{"data":{"sales":[{"id":"sale"}]}}',
    undefined,
  );
  expect(host.latest().datasets[0]).toMatchObject({
    query: {
      transformation: "return edited;",
      lastRun: {
        transformation: "return edited;",
        fetchedAt: first.query.lastRun!.fetchedAt,
      },
    },
    data: { values: { id: ["edited"] } },
  });
});
it("retains accepted response after transformation failure and last successful data on bad refresh", async () => {
  const host = setup();
  transform.mockRejectedValueOnce(new Error("Bad code"));
  clickRun();
  await screen.findByText("Bad code");
  expect(
    screen.getByRole("button", { name: "Apply transformation" }),
  ).toHaveProperty("disabled", false);
  edit("JavaScript transformation", "return repaired;");
  fireEvent.click(screen.getByRole("button", { name: "Apply transformation" }));
  await done();
  const saved = host.latest().datasets[0];
  host.execute.mockResolvedValueOnce({
    data: { sales: [] },
    errors: [{ message: "Incomplete" }],
  });
  clickRun();
  await screen.findByText("GraphQL: Incomplete");
  expect(host.latest().datasets[0]).toBe(saved);
  expect(transform).toHaveBeenCalledTimes(2);
});
it.each(["GraphQL", "Variables (JSON)", "Operation name"])(
  "invalidates cached response after editing %s",
  async (label) => {
    const host = setup();
    clickRun();
    await done();
    edit(label, label === "Variables (JSON)" ? '{"n":1}' : "changed");
    expect(
      screen.getByRole("button", { name: "Apply transformation" }),
    ).toHaveProperty("disabled", true);
    expect(screen.queryByText("Raw GraphQL response")).toBeNull();
    expect(host.execute).toHaveBeenCalledTimes(1);
  },
);
it("discards obsolete fetches and transforms after edits or external replacement", async () => {
  const job = deferred<GraphQLResponse>();
  const host = setup(vi.fn(() => job.promise));
  clickRun();
  edit("GraphQL", "{other}");
  await act(async () => job.resolve({ data: { sales: [] } }));
  expect(transform).not.toHaveBeenCalled();
  const transformation = deferred<TableData>();
  transform.mockReturnValueOnce(transformation.promise);
  host.execute.mockResolvedValueOnce({ data: { sales: [] } });
  clickRun();
  await waitFor(() => expect(transform).toHaveBeenCalledTimes(1));
  const old = host.latest();
  host.replace({ ...old });
  await act(async () => transformation.resolve(table));
  expect(host.latest().datasets[0]).toBe(old.datasets[0]);
  expect(
    screen.getByRole("button", { name: "Apply transformation" }),
  ).toHaveProperty("disabled", true);
});
it("invalidates cache when replacing or removing the connector", async () => {
  const host = setup();
  clickRun();
  await done();
  host.connections([
    {
      kind: "graphql",
      id: "gql",
      name: "Replacement",
      connector: { execute: vi.fn() },
    },
  ]);
  expect(
    screen.getByRole("button", { name: "Apply transformation" }),
  ).toHaveProperty("disabled", true);
  host.connections([]);
  expect(screen.getByRole("button", { name: "Refresh" })).toHaveProperty(
    "disabled",
    true,
  );
});
it("uses the latest row limit and rejects results after unmount", async () => {
  const host = setup();
  const job = deferred<TableData>();
  transform.mockReturnValueOnce(job.promise);
  clickRun();
  await waitFor(() => expect(transform).toHaveBeenCalledTimes(1));
  host.limit(0);
  await act(async () => job.resolve(table));
  await screen.findByText(/exceeds 0 rows/);
  const next = deferred<TableData>();
  transform.mockReturnValueOnce(next.promise);
  clickRun();
  await waitFor(() => expect(transform).toHaveBeenCalledTimes(2));
  host.visible(false);
  await act(async () => next.resolve(table));
  expect(host.latest().datasets[0]).toMatchObject({ data: { rowIds: [] } });
});
it("preserves shared session responses across editor remounts and deletes orphaned cache entries", async () => {
  transform.mockResolvedValue(table);
  const session = createQuerySession();
  const connector = { execute: vi.fn(async () => ({ data: { sales: [] } })) };
  const connections: Connection[] = [
    { kind: "graphql", id: "gql", name: "GraphQL", connector },
  ];
  let latest = graphqlDocument();
  if (latest.datasets[0].kind === "source")
    latest.datasets[0].query = { ...graphqlDefinition };
  function Host() {
    const [value, onChange] = useState(latest);
    latest = value;
    return (
      <QuerySessionContext.Provider value={session}>
        <QueryDatasetEditor
          value={value}
          onChange={onChange}
          datasetId="graphql"
          connections={connections}
        />
      </QuerySessionContext.Provider>
    );
  }
  const view = render(<Host />);
  clickRun();
  await done();
  view.unmount();
  render(<Host />);
  expect(
    screen.getByRole("button", { name: "Apply transformation" }),
  ).toHaveProperty("disabled", false);
  reconcileGraphQLCache(session, { ...latest, datasets: [] }, connections);
  expect(session.responses.size).toBe(0);
});
it.each([
  "mutation {remove}",
  "subscription {changes}",
  "query A {a} query B {b}",
])("does not execute invalid operations: %s", async (query) => {
  const host = setup();
  edit("GraphQL", query);
  clickRun();
  await screen.findByRole("alert");
  expect(host.execute).not.toHaveBeenCalled();
});
it("preserves empty schemas and reports incompatible output IDs", async () => {
  const host = setup();
  transform.mockResolvedValueOnce({ columns: [], rowIds: [], values: {} });
  clickRun();
  await done();
  await screen.findByText(/Output schema changed/);
  expect(executeDocument(host.latest()).errors.derived).toContain(
    "Unknown column",
  );
});
