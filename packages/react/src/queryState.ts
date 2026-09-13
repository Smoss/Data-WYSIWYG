import {
  createContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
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
  DatasetQuery,
} from "@data-wysiwyg/document";
import type {
  Connection,
  QueryDatasetEditorProps,
} from "./QueryDatasetEditor.js";

type SchemaEntry = { connector: Connector; promise: Promise<DatabaseSchema> };
export function createQuerySession() {
  const listeners = new Set<() => void>();
  return {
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
type QuerySession = ReturnType<typeof createQuerySession>;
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

export function useDatabaseSchema(
  session: QuerySession,
  connection?: Connection,
) {
  const [state, setState] = useState<SchemaState>({ status: "idle" });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ status: connection ? "loading" : "idle" });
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
        if (active) setState({ status: "success", data });
      },
      (error) => {
        if (session.schemas.get(id) === entry) session.schemas.delete(id);
        if (active) setState({ status: "error", error: message(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [connection?.id, connection?.connector, revision, session]);
  function refresh() {
    if (connection) session.schemas.delete(connection.id);
    setRevision((n) => n + 1);
  }
  return { state, refresh };
}

type Source = Extract<Dataset, { kind: "source" }>;
type Feedback = { error?: string; notice?: string };
type ExecutionInputs = Pick<
  QueryDatasetEditorProps,
  "value" | "onChange" | "datasetId" | "executionOptions"
> & {
  source?: Source;
  connection?: Connection;
};
export function useQueryExecution(
  session: QuerySession,
  inputs: ExecutionInputs,
) {
  const generation = useQueryGeneration(session);
  const pending = useSyncExternalStore(
    session.subscribe,
    () => session.active.has(inputs.datasetId),
    () => false,
  );
  const [feedback, setFeedback] = useState<Feedback>({});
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
      setFeedback((value) => (value.error || value.notice ? {} : value));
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

  function invalidate() {
    request.current.token++;
    setFeedback({});
  }
  function emit(next: DashboardDocument) {
    const current = request.current;
    current.inputs = {
      ...current.inputs,
      value: next,
      source: next.datasets.find(
        (d): d is Source => d.id === inputs.datasetId && d.kind === "source",
      ),
    };
    current.inputs.onChange(next);
  }
  function updateQuery(query: DatasetQuery) {
    const current = request.current.inputs;
    if (!current.source) return;
    invalidate();
    emit({
      ...current.value,
      datasets: current.value.datasets.map((d) =>
        d.id === current.datasetId ? { ...current.source!, query } : d,
      ),
    });
  }
  async function run() {
    const current = request.current.inputs;
    const { source, connection, datasetId } = current;
    const executed = source?.query;
    if (!connection || !executed?.sql.trim() || session.active.has(datasetId))
      return;
    const token = ++request.current.token;
    const startedGeneration = session.generation;
    session.active.add(datasetId);
    session.notify();
    setFeedback({});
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
      setFeedback(
        changed.length
          ? {
              notice: `Output schema changed: ${changed.map((c) => c.name).join(", ")}. Check dependent transformations and widgets.`,
            }
          : {},
      );
    } catch (error) {
      if (valid()) setFeedback({ error: message(error) });
    } finally {
      session.active.delete(datasetId);
      session.notify();
    }
  }
  return { pending, feedback, invalidate, updateQuery, run };
}
