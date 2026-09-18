import { AssistantPanel } from "./AssistantPanel.js";
import type { AssistantAdapter } from "@data-wysiwyg/assistant";
import { groupConnections } from "./connections.js";
import { reconcileJSONCache } from "./queryState.js";
import { MCP_STARTER } from "./mcp.js";
import { GRAPHQL_STARTER } from "./graphql.js";
import { widgetTypes, isFilterWidgetType } from "@data-wysiwyg/document";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { uid } from "@data-wysiwyg/data";
import {
  createWidget,
  type DashboardDocument,
  type Dataset,
  type DatasetQuery,
  type ExecutionOptions,
  type WidgetType,
} from "@data-wysiwyg/document";
import type {
  WorkerFactory,
  TransformationOptions,
} from "@data-wysiwyg/worker";
import {
  useDocumentHistory,
  useEngine,
  type ControlledProps,
} from "./state.js";
import { FileUpload } from "./Upload.js";
import { DatasetEditor } from "./DatasetEditor.js";
import { PipelineEditor } from "./PipelineEditor.js";
import { ChartEditor } from "./ChartEditor.js";
import {
  QueryDatasetEditor,
  QuerySessionContext,
  createQuerySession,
  type Connection,
} from "./QueryDatasetEditor.js";
import { DashboardCanvas } from "./Canvas.js";
function datasetLabel(dataset: Dataset): string {
  switch (dataset.kind) {
    case "derived":
      return "↳";
    case "source": {
      if (!dataset.query) return "▦";
      const kind = dataset.query.kind;
      switch (kind) {
        case "sql":
          return "SQL";
        case "mcp":
          return "MCP";
        case "graphql":
          return "GQL";
        default: {
          const unsupported: never = kind;
          throw new Error(`Unsupported query kind: ${unsupported}`);
        }
      }
    }
    default: {
      const unsupported: never = dataset;
      throw new Error(`Unsupported dataset: ${String(unsupported)}`);
    }
  }
}
export interface DashboardEditorProps extends ControlledProps {
  assistant?: AssistantAdapter;
  transformationOptions?: TransformationOptions;
  connections?: readonly Connection[];
  workerFactory?: WorkerFactory;
  executionOptions?: ExecutionOptions;
  slots?: {
    toolbar?: (context: {
      value: DashboardDocument;
      onChange: (doc: DashboardDocument) => void;
    }) => ReactNode;
    upload?: (open: () => void) => ReactNode;
  };
}
export function DashboardEditor({
  value,
  onChange,
  className = "",
  workerFactory,
  executionOptions,
  slots,
  connections = [],
  transformationOptions,
  assistant,
}: DashboardEditorProps) {
  const history = useDocumentHistory(value, onChange);
  const engine = useEngine(value, workerFactory, executionOptions);
  const [querySession] = useState(createQuerySession);
  useLayoutEffect(() => {
    if (querySession.generation !== history.session) {
      querySession.generation = history.session;
      querySession.notify();
    }
  }, [querySession, history.session]);
  useLayoutEffect(() => {
    reconcileJSONCache(querySession, value, connections);
  });
  const availableConnections = groupConnections(connections);
  const configError = availableConnections.error;
  const [tab, setTab] = useState<"dashboard" | "data">("dashboard"),
    [datasetId, setDatasetId] = useState(""),
    [selected, setSelected] = useState("");
  const dataset =
      value.datasets.find((d) => d.id === datasetId) ?? value.datasets[0],
    widget = value.widgets.find((w) => w.id === selected);
  const live = useRef({ value, revision: 0 });
  if (live.current.value !== value) {
    live.current = { value, revision: live.current.revision + 1 };
  }
  const commit = (next: DashboardDocument) => {
    if (next !== live.current.value)
      live.current = { value: next, revision: live.current.revision + 1 };
    history.commit(next);
  };
  function addWidget(type: WidgetType) {
    const w = createWidget(type, dataset?.id ?? "");
    const columns = engine.result?.datasets[w.datasetId]?.columns ?? [];
    w.x = columns[0]?.id;
    w.y = columns.find((c) => c.type === "number")?.id;
    if (type === "kpi") w.aggregate = "sum";
    if (isFilterWidgetType(type))
      w.filter = {
        column:
          (type === "range-filter"
            ? columns.find((c) => c.type === "number")
            : columns[0]
          )?.id ?? "",
      };
    w.layout.y = value.widgets.reduce(
      (n, w) => Math.max(n, w.layout.y + w.layout.h),
      0,
    );
    commit({ ...value, widgets: [...value.widgets, w] });
    setSelected(w.id);
    setTab("dashboard");
  }
  function addQueryDataset(kind: Connection["kind"]) {
    const connection = availableConnections[kind][0];
    if (!connection) return;
    let name: string;
    let query: DatasetQuery;
    switch (kind) {
      case "sql":
        name = "Database query";
        query = { kind: "sql", connectionId: connection.id, sql: "" };
        break;
      case "mcp":
        name = "MCP tool";
        query = {
          kind: "mcp",
          connectionId: connection.id,
          tool: "",
          arguments: "{}",
          transformation: MCP_STARTER,
        };
        break;
      case "graphql":
        name = "GraphQL query";
        query = {
          kind: "graphql",
          connectionId: connection.id,
          query: "query { sales { id region revenue } }",
          variables: "{}",
          transformation: GRAPHQL_STARTER,
        };
        break;
      default: {
        const unsupported: never = kind;
        throw new Error(`Unsupported query kind: ${unsupported}`);
      }
    }
    const id = uid();
    commit({
      ...value,
      datasets: [
        ...value.datasets,
        {
          id,
          name,
          kind: "source",
          data: { columns: [], values: {}, rowIds: [] },
          query,
        },
      ],
    });
    setDatasetId(id);
    setTab("data");
  }
  function addDerivedDataset() {
    if (!dataset) return;
    const id = uid();
    commit({
      ...value,
      datasets: [
        ...value.datasets,
        {
          id,
          name: `${dataset.name} prepared`,
          kind: "derived",
          sourceId: dataset.id,
          steps: [],
        },
      ],
    });
    setDatasetId(id);
    setTab("data");
  }
  function duplicateWidget() {
    if (!widget) return;
    const copy = {
      ...widget,
      id: uid(),
      title: `${widget.title} copy`,
      layout: {
        ...widget.layout,
        y: widget.layout.y + widget.layout.h,
      },
    };
    commit({ ...value, widgets: [...value.widgets, copy] });
    setSelected(copy.id);
  }
  function deleteWidget() {
    commit({
      ...value,
      widgets: value.widgets.filter((w) => w.id !== selected),
    });
    setSelected("");
  }
  function renameDataset(name: string) {
    if (!dataset) return;
    commit({
      ...value,
      datasets: value.datasets.map((item) =>
        item.id === dataset.id ? { ...item, name } : item,
      ),
    });
  }
  function deleteDataset() {
    if (!dataset) return;
    commit({
      ...value,
      datasets: value.datasets.filter((item) => item.id !== dataset.id),
    });
  }
  return (
    <QuerySessionContext.Provider value={querySession}>
      <div className={`dw-root dw-editor ${className}`}>
        <header className="dw-toolbar">
          <div className="dw-brand">
            <span className="dw-logo">▥</span>
            <strong>Data studio</strong>
            <small>EDITOR</small>
          </div>
          <nav aria-label="Editor view">
            <button
              type="button"
              aria-pressed={tab === "dashboard"}
              onClick={() => setTab("dashboard")}
            >
              Dashboard
            </button>
            <button
              type="button"
              aria-pressed={tab === "data"}
              onClick={() => setTab("data")}
            >
              Datasets <span>{value.datasets.length}</span>
            </button>
          </nav>
          <div className="dw-toolbar-actions">
            <button
              type="button"
              onClick={history.undo}
              disabled={!history.canUndo}
            >
              Undo
            </button>
            <button
              type="button"
              onClick={history.redo}
              disabled={!history.canRedo}
            >
              Redo
            </button>
            {availableConnections.sql.length > 0 && (
              <button
                type="button"
                disabled={!!configError}
                onClick={() => addQueryDataset("sql")}
              >
                Database query
              </button>
            )}
            {availableConnections.graphql.length > 0 && (
              <button
                type="button"
                disabled={!!configError}
                onClick={() => addQueryDataset("graphql")}
              >
                GraphQL query
              </button>
            )}
            {availableConnections.mcp.length > 0 && (
              <button
                type="button"
                disabled={!!configError}
                onClick={() => addQueryDataset("mcp")}
              >
                MCP tool
              </button>
            )}
            <FileUpload
              value={value}
              onChange={commit}
              workerFactory={workerFactory}
              renderTrigger={slots?.upload}
            />
            {slots?.toolbar?.({ value, onChange: commit })}
          </div>
        </header>
        {assistant && (
          <AssistantPanel
            key={history.session}
            adapter={assistant}
            host={{
              getDocument: () => live.current.value,
              getRevision: () => live.current.revision,
              getConnections: () => connections,
              commit: (next, revision) => {
                if (revision !== live.current.revision)
                  throw new Error(
                    "Dashboard changed. Inspect it again before editing.",
                  );
                commit(next);
              },
              workerFactory,
              executionOptions,
              transformationOptions,
            }}
          />
        )}
        <div className="dw-workspace">
          <aside className="dw-sidebar">
            <h3>
              Datasets <small>{value.datasets.length}</small>
            </h3>
            {value.datasets.map((d) => (
              <button
                type="button"
                className={`dw-dataset-item ${dataset?.id === d.id ? "is-active" : ""}`}
                key={d.id}
                onClick={() => {
                  setDatasetId(d.id);
                  setTab("data");
                }}
              >
                <span>
                  {datasetLabel(d)} {d.name}
                </span>
                <small>
                  {engine.result?.datasets[d.id]?.length.toLocaleString() ??
                    "—"}{" "}
                  rows
                </small>
              </button>
            ))}
            {!value.datasets.length && (
              <p className="dw-muted">Upload a file or add a database query.</p>
            )}
            {dataset && (
              <button
                type="button"
                className="dw-wide"
                onClick={addDerivedDataset}
              >
                ＋ Derived dataset
              </button>
            )}
            <h3>Add widget</h3>
            <div className="dw-widget-palette">
              {widgetTypes.map((t) => (
                <button
                  type="button"
                  key={t}
                  disabled={!value.datasets.length}
                  onClick={() => addWidget(t)}
                >
                  {t.replace("-", " ")}
                </button>
              ))}
            </div>
            <p className="dw-local-note">
              Local processing
              <br />
              <span>Persistence belongs to your app.</span>
            </p>
          </aside>
          <main className="dw-main">
            {configError && <p role="alert">{configError}</p>}
            <div className="dw-status" aria-live="polite">
              {engine.pending ? (
                <>
                  <span>Processing data…</span>
                  <button type="button" onClick={engine.cancel}>
                    Cancel
                  </button>
                </>
              ) : engine.error ? (
                <span role="alert">{engine.error}</span>
              ) : (
                <span>
                  {value.datasets.length} datasets · {value.widgets.length}{" "}
                  widgets
                </span>
              )}
            </div>
            {tab === "dashboard" ? (
              <DashboardCanvas
                value={value}
                result={engine.result}
                onChange={commit}
                selected={selected}
                onSelect={setSelected}
              />
            ) : dataset ? (
              <>
                <div className="dw-dataset-actions">
                  <label>
                    Dataset name
                    <input
                      value={dataset.name}
                      onChange={(e) => renameDataset(e.target.value)}
                    />
                  </label>
                  <button type="button" onClick={deleteDataset}>
                    Delete dataset
                  </button>
                </div>
                {dataset.kind === "source" && dataset.query && (
                  <QueryDatasetEditor
                    value={value}
                    onChange={commit}
                    datasetId={dataset.id}
                    connections={connections}
                    transformationOptions={transformationOptions}
                    executionOptions={executionOptions}
                  />
                )}
                <DatasetEditor
                  value={value}
                  onChange={commit}
                  datasetId={dataset.id}
                  client={engine.client}
                  info={engine.result?.datasets[dataset.id]}
                />
                {dataset.kind === "derived" && (
                  <PipelineEditor
                    value={value}
                    onChange={commit}
                    datasetId={dataset.id}
                    datasets={engine.result?.datasets ?? {}}
                  />
                )}
              </>
            ) : (
              <p className="dw-empty">
                Upload a file or add a database query to get started.
              </p>
            )}
          </main>
          {tab === "dashboard" && (
            <aside className="dw-right">
              <ChartEditor
                value={value}
                onChange={commit}
                widgetId={selected}
                datasets={engine.result?.datasets ?? {}}
              />
              {widget && (
                <div className="dw-widget-actions">
                  <button type="button" onClick={duplicateWidget}>
                    Duplicate widget
                  </button>
                  <button type="button" onClick={deleteWidget}>
                    Delete widget
                  </button>
                </div>
              )}
            </aside>
          )}
        </div>
      </div>
    </QuerySessionContext.Provider>
  );
}
export interface DashboardViewerProps {
  value: DashboardDocument;
  className?: string;
  workerFactory?: WorkerFactory;
  executionOptions?: ExecutionOptions;
}
export function DashboardViewer({
  value,
  className = "",
  workerFactory,
  executionOptions,
}: DashboardViewerProps) {
  const [local, setLocal] = useState(value);
  const previous = useRef(value);
  // Incoming host replacement also clears transient viewer filters.
  if (previous.current !== value) {
    previous.current = value;
    setLocal(value);
  }
  const engine = useEngine(local, workerFactory, executionOptions);
  return (
    <div className={`dw-root dw-viewer ${className}`}>
      {engine.error && <p role="alert">{engine.error}</p>}
      <DashboardCanvas
        value={local}
        result={engine.result}
        onChange={setLocal}
        readOnly
      />
    </div>
  );
}
