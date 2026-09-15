import { useQueryExecution } from "./useQueryExecution.js";
export { useQueryGeneration } from "./useQueryExecution.js";
import type { SQLConnection } from "./connections.js";
import { createContext, useEffect, useLayoutEffect, useReducer } from "react";
import {
  DataFrame,
  type Connector,
  type DatabaseSchema,
} from "@data-wysiwyg/data";
import type {
  DashboardDocument,
  Dataset,
  SQLDatasetQuery,
  GraphQLDatasetQuery,
  MCPDatasetQuery,
} from "@data-wysiwyg/document";
import type {
  Connection,
  GraphQLConnection,
  MCPConnection,
  QueryDatasetEditorProps,
} from "./QueryDatasetEditor.js";

type SchemaEntry = { connector: Connector; promise: Promise<DatabaseSchema> };
export function createQuerySession() {
  const listeners = new Set<() => void>();
  return {
    responses: new Map<string, JSONCacheEntry>(),
    schemas: new Map<string, SchemaEntry>(),
    generation: 0,
    active: new Set<string>(),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify: () => {
      for (const listener of listeners) listener();
    },
  };
}
export type QuerySession = ReturnType<typeof createQuerySession>;
export const QuerySessionContext = createContext<QuerySession | null>(null);
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
type SchemaState =
  | { status: "idle" | "loading" }
  | { status: "success"; data: DatabaseSchema }
  | { status: "error"; error: string };

type EditorState = {
  draft: string;
  search: string;
  schema: SchemaState;
  schemaRevision: number;
};
type EditorAction =
  | { type: "draftSynced" | "draftChanged" | "queryChanged"; sql: string }
  | { type: "searchChanged"; search: string }
  | { type: "schemaRequested"; connected: boolean }
  | { type: "schemaLoaded"; data: DatabaseSchema }
  | { type: "schemaFailed"; error: string }
  | { type: "schemaRefreshRequested" };
function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "draftSynced":
      return state.draft === action.sql
        ? state
        : { ...state, draft: action.sql };
    case "draftChanged":
    case "queryChanged":
      return { ...state, draft: action.sql };
    case "searchChanged":
      return { ...state, search: action.search };
    case "schemaRequested":
      return {
        ...state,
        schema: { status: action.connected ? "loading" : "idle" },
      };
    case "schemaLoaded":
      return { ...state, schema: { status: "success", data: action.data } };
    case "schemaFailed":
      return { ...state, schema: { status: "error", error: action.error } };
    case "schemaRefreshRequested":
      return {
        ...state,
        schema: { status: "loading" },
        schemaRevision: state.schemaRevision + 1,
      };
  }
}

type Source = Omit<Extract<Dataset, { kind: "source" }>, "query"> & {
  query?: SQLDatasetQuery;
};
type EditorInputs = Pick<
  QueryDatasetEditorProps,
  "value" | "onChange" | "datasetId" | "executionOptions"
> & {
  source?: Source;
  connection?: SQLConnection;
};
export function useQueryEditorState(
  session: QuerySession,
  inputs: EditorInputs,
) {
  const execution = useQueryExecution(
    session,
    inputs.datasetId,
    inputs,
    (input) => [
      input.source?.query,
      input.source?.data,
      input.connection?.connector,
    ],
  );
  const { generation, latest: request } = execution;
  const [state, dispatch] = useReducer(editorReducer, {
    draft: inputs.source?.query?.sql ?? "",
    search: "",
    schema: { status: "idle" },
    schemaRevision: 0,
  });
  useLayoutEffect(() => {
    dispatch({ type: "draftSynced", sql: inputs.source?.query?.sql ?? "" });
  }, [inputs.source?.query, generation]);
  useEffect(() => {
    let active = true;
    const connection = inputs.connection;
    dispatch({ type: "schemaRequested", connected: !!connection });
    if (!connection) return;
    const { id, connector } = connection;
    let entry = session.schemas.get(id);
    if (!entry || entry.connector !== connector) {
      entry = {
        connector,
        promise: Promise.resolve().then(() => connector.discoverSchema()),
      };
      session.schemas.set(id, entry);
    }
    entry.promise.then(
      (data) => {
        if (active) dispatch({ type: "schemaLoaded", data });
      },
      (error) => {
        if (session.schemas.get(id) === entry) session.schemas.delete(id);
        if (active) dispatch({ type: "schemaFailed", error: message(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [
    inputs.connection?.id,
    inputs.connection?.connector,
    state.schemaRevision,
    session,
  ]);

  function setSearch(search: string) {
    dispatch({ type: "searchChanged", search });
  }
  function refreshSchema() {
    const connection = request.current.connection;
    if (!connection) return;
    session.schemas.delete(connection.id);
    dispatch({ type: "schemaRefreshRequested" });
  }
  function editDraft(sql: string) {
    const query = request.current.source?.query;
    if (query) updateQuery({ ...query, sql });
  }
  function saveDraft() {
    const query = request.current.source?.query;
    if (query && state.draft !== query.sql)
      updateQuery({ ...query, sql: state.draft });
  }
  function selectConnection(connectionId: string) {
    const query = request.current.source?.query;
    if (query) updateQuery({ ...query, sql: state.draft, connectionId });
  }
  function emit(next: DashboardDocument) {
    const current = request.current;
    request.current = {
      ...current,
      value: next,
      source: next.datasets.find(
        (d): d is Source =>
          d.id === inputs.datasetId &&
          d.kind === "source" &&
          d.query?.kind === "sql",
      ),
    };
    request.current.onChange(next);
  }
  function updateQuery(query: SQLDatasetQuery) {
    const current = request.current;
    if (!current.source) return;
    execution.invalidate();
    dispatch({ type: "queryChanged", sql: query.sql });
    emit({
      ...current.value,
      datasets: current.value.datasets.map((d) =>
        d.id === current.datasetId ? { ...current.source!, query } : d,
      ),
    });
  }
  async function run() {
    saveDraft();
    const current = request.current;
    const { source, connection, datasetId } = current;
    const executed = source?.query;
    if (!connection || !executed?.sql.trim()) return;
    await execution.run(async ({ isCurrent }) => {
      const result = await connection.connector.query(executed.sql);
      if (!isCurrent()) return;
      // Limits belong to the committed host configuration, not the invocation.
      const maxRows = request.current.executionOptions?.maxRows ?? 1_000_000;
      if (result.rowIds.length > maxRows)
        throw new Error(
          `Query result exceeds ${maxRows.toLocaleString()} rows. Narrow your SQL query and run again.`,
        );
      const data = new DataFrame(result).toJSON();
      const changed = source!.data.columns.filter(
        (old) =>
          !data.columns.some(
            (next) => next.id === old.id && next.type === old.type,
          ),
      );
      const latest = request.current;
      emit({
        ...latest.value,
        datasets: latest.value.datasets.map((d) =>
          d.id === datasetId
            ? {
                ...latest.source!,
                data,
                query: {
                  ...executed,
                  lastRun: {
                    kind: "sql",
                    connectionId: executed.connectionId,
                    sql: executed.sql,
                    completedAt: new Date().toISOString(),
                  },
                },
              }
            : d,
        ),
      });
      return changed.length
        ? `Output schema changed: ${changed.map((c) => c.name).join(", ")}. Check dependent transformations and widgets.`
        : undefined;
    });
  }

  return {
    state: { ...state, feedback: execution.feedback },
    pending: execution.pending,
    editDraft,
    saveDraft,
    selectConnection,
    setSearch,
    refreshSchema,
    run,
  };
}

export interface JSONCacheEntry {
  generation: number;
  connector: GraphQLConnection["connector"] | MCPConnection["connector"];
  key: string;
  responseJSON: string;
  fetchedAt: string;
}
export function jsonRequestKey(query: GraphQLDatasetQuery | MCPDatasetQuery) {
  if (query.kind === "mcp")
    return JSON.stringify([
      "mcp",
      query.connectionId,
      query.tool,
      query.arguments,
    ]);
  return JSON.stringify([
    query.kind,
    query.connectionId,
    query.query,
    query.variables,
    query.operationName ?? "",
  ]);
}
/** Reconcile all datasets, including those whose editor is currently hidden. */
export function reconcileJSONCache(
  session: QuerySession,
  value: DashboardDocument,
  connections: readonly Connection[],
) {
  for (const [id, entry] of session.responses) {
    const dataset = value.datasets.find((d) => d.id === id);
    const query = dataset?.kind === "source" ? dataset.query : undefined;
    const connection = connections.find((c) => c.id === query?.connectionId);
    if (
      entry.generation !== session.generation ||
      (query?.kind !== "graphql" && query?.kind !== "mcp") ||
      entry.key !== jsonRequestKey(query) ||
      connection?.kind !== query.kind ||
      entry.connector !== connection.connector
    )
      session.responses.delete(id);
  }
}
