import {
  createContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useReducer,
  useSyncExternalStore,
} from "react";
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
} from "@data-wysiwyg/document";
import type {
  Connection,
  SQLConnection,
  GraphQLConnection,
  QueryDatasetEditorProps,
} from "./QueryDatasetEditor.js";

type SchemaEntry = { connector: Connector; promise: Promise<DatabaseSchema> };
export function createQuerySession() {
  const listeners = new Set<() => void>();
  return {
    responses: new Map<string, GraphQLCacheEntry>(),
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
export function useQueryGeneration(session: QuerySession) {
  return useSyncExternalStore(
    session.subscribe,
    () => session.generation,
    () => 0,
  );
}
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
  feedback: Feedback;
};
type EditorAction =
  | { type: "draftSynced" | "draftChanged" | "queryChanged"; sql: string }
  | { type: "searchChanged"; search: string }
  | { type: "schemaRequested"; connected: boolean }
  | { type: "schemaLoaded"; data: DatabaseSchema }
  | { type: "schemaFailed"; error: string }
  | { type: "schemaRefreshRequested" }
  | { type: "inputsChanged" | "queryStarted" }
  | { type: "querySucceeded"; notice?: string }
  | { type: "queryFailed"; error: string };
function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "draftSynced":
      return state.draft === action.sql
        ? state
        : { ...state, draft: action.sql };
    case "draftChanged":
    case "queryChanged":
      return { ...state, draft: action.sql, feedback: {} };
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
    case "inputsChanged":
    case "queryStarted":
      return state.feedback.error || state.feedback.notice
        ? { ...state, feedback: {} }
        : state;
    case "querySucceeded":
      return { ...state, feedback: { notice: action.notice } };
    case "queryFailed":
      return { ...state, feedback: { error: action.error } };
  }
}

type Source = Omit<Extract<Dataset, { kind: "source" }>, "query"> & {
  query?: SQLDatasetQuery;
};
type Feedback = { error?: string; notice?: string };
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
  const generation = useQueryGeneration(session);
  const pending = useSyncExternalStore(
    session.subscribe,
    () => session.active.has(inputs.datasetId),
    () => false,
  );
  const [state, dispatch] = useReducer(editorReducer, {
    draft: inputs.source?.query?.sql ?? "",
    search: "",
    schema: { status: "idle" },
    schemaRevision: 0,
    feedback: {},
  });
  const request = useRef({ mounted: false, token: 0, generation, inputs });
  useLayoutEffect(() => {
    const current = request.current;
    const previous = current.inputs;
    if (
      previous.source?.query !== inputs.source?.query ||
      previous.source?.data !== inputs.source?.data ||
      previous.connection?.connector !== inputs.connection?.connector ||
      current.generation !== generation
    ) {
      current.token++;
      dispatch({ type: "inputsChanged" });
    }
    current.inputs = inputs;
    current.generation = generation;
  });
  useLayoutEffect(() => {
    request.current.mounted = true;
    return () => {
      request.current.mounted = false;
      request.current.token++;
    };
  }, []);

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
    const connection = request.current.inputs.connection;
    if (!connection) return;
    session.schemas.delete(connection.id);
    dispatch({ type: "schemaRefreshRequested" });
  }
  function editDraft(sql: string) {
    const query = request.current.inputs.source?.query;
    if (query) updateQuery({ ...query, sql });
  }
  function saveDraft() {
    const query = request.current.inputs.source?.query;
    if (query && state.draft !== query.sql)
      updateQuery({ ...query, sql: state.draft });
  }
  function selectConnection(connectionId: string) {
    const query = request.current.inputs.source?.query;
    if (query) updateQuery({ ...query, sql: state.draft, connectionId });
  }
  function emit(next: DashboardDocument) {
    const current = request.current;
    current.inputs = {
      ...current.inputs,
      value: next,
      source: next.datasets.find(
        (d): d is Source =>
          d.id === inputs.datasetId &&
          d.kind === "source" &&
          d.query?.kind !== "graphql",
      ),
    };
    current.inputs.onChange(next);
  }
  function updateQuery(query: SQLDatasetQuery) {
    const current = request.current.inputs;
    if (!current.source) return;
    request.current.token++;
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
    const current = request.current.inputs;
    const { source, connection, datasetId } = current;
    const executed = source?.query;
    if (!connection || !executed?.sql.trim() || session.active.has(datasetId))
      return;
    const token = ++request.current.token;
    const startedGeneration = session.generation;
    session.active.add(datasetId);
    session.notify();
    dispatch({ type: "queryStarted" });
    const valid = () =>
      request.current.mounted &&
      request.current.token === token &&
      session.generation === startedGeneration;
    try {
      const result = await connection.connector.query(executed.sql);
      if (!valid()) return;
      // Limits belong to the committed host configuration, not the invocation.
      const maxRows =
        request.current.inputs.executionOptions?.maxRows ?? 1_000_000;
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
      const latest = request.current.inputs;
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
                    connectionId: executed.connectionId,
                    sql: executed.sql,
                    completedAt: new Date().toISOString(),
                  },
                },
              }
            : d,
        ),
      });
      dispatch({
        type: "querySucceeded",
        notice: changed.length
          ? `Output schema changed: ${changed.map((c) => c.name).join(", ")}. Check dependent transformations and widgets.`
          : undefined,
      });
    } catch (error) {
      if (valid()) dispatch({ type: "queryFailed", error: message(error) });
    } finally {
      session.active.delete(datasetId);
      session.notify();
    }
  }
  return {
    state,
    pending,
    editDraft,
    saveDraft,
    selectConnection,
    setSearch,
    refreshSchema,
    run,
  };
}

export interface GraphQLCacheEntry {
  generation: number;
  connector: GraphQLConnection["connector"];
  key: string;
  responseJSON: string;
  fetchedAt: string;
}
export function graphqlRequestKey(query: GraphQLDatasetQuery) {
  return JSON.stringify([
    query.connectionId,
    query.query,
    query.variables,
    query.operationName ?? "",
  ]);
}
/** Reconcile all datasets, including those whose editor is currently hidden. */
export function reconcileGraphQLCache(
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
      query?.kind !== "graphql" ||
      entry.key !== graphqlRequestKey(query) ||
      connection?.kind !== "graphql" ||
      entry.connector !== connection.connector
    )
      session.responses.delete(id);
  }
}
