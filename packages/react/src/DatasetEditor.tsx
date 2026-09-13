import { type Cell, type TableData } from "@data-wysiwyg/data";
import { editSourceCell } from "@data-wysiwyg/document";
import type { DatasetInfo, EngineClient } from "@data-wysiwyg/worker";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { EditableCell } from "./EditableCell.js";
import { useEngine, type ControlledProps } from "./state.js";
const GRID = {
  rowHeight: 34,
  columnWidth: 155,
  viewportHeight: 400,
  minWidth: 500,
  overscan: 3,
  pageSize: 100,
  fetchSize: 150,
  visibleRows: 19,
} as const;
export interface DatasetEditorProps extends ControlledProps {
  datasetId: string;
  client?: EngineClient;
  info?: DatasetInfo;
  readOnly?: boolean;
}
export function DatasetEditor({
  value,
  onChange,
  datasetId,
  client,
  info,
  readOnly,
  className = "",
  workerFactory,
  executionOptions,
}: DatasetEditorProps) {
  const ownEngine = useEngine(value, workerFactory, executionOptions, !client);
  client = client ?? ownEngine.client;
  info = info ?? ownEngine.result?.datasets[datasetId];
  const ds = value.datasets.find((d) => d.id === datasetId);
  readOnly = readOnly || (ds?.kind === "source" && !!ds.query);
  const scrollElement = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const [page, setPage] = useState<{ offset: number; data: TableData }>();
  const [error, setError] = useState("");
  const source = ds?.kind === "source" ? ds.data : undefined;
  const length = source?.rowIds.length ?? info?.length ?? 0,
    columns = source?.columns ?? info?.columns ?? [];
  const start = Math.max(
      0,
      Math.floor(scroll / GRID.rowHeight) - GRID.overscan,
    ),
    offset = Math.floor(start / GRID.pageSize) * GRID.pageSize;
  useEffect(() => {
    setScroll(0);
    if (scrollElement.current) scrollElement.current.scrollTop = 0;
    setPage(undefined);
    setError("");
  }, [datasetId]);
  useEffect(() => {
    if (source || !client || !info || info.error) return;
    let active = true;
    setPage(undefined);
    client.page(datasetId, offset, GRID.fetchSize).then(
      (data) => {
        if (active) {
          setPage({ offset, data });
          setError("");
        }
      },
      (e) => {
        if (active && e.name !== "AbortError") setError(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, [datasetId, offset, client, info, source]);
  function commitCell(
    rowId: string | undefined,
    columnId: string,
    next: Cell,
  ): void {
    if (!rowId) return;
    try {
      onChange(editSourceCell(value, datasetId, rowId, columnId, next));
      setError("");
    } catch (error) {
      setError((error as Error).message);
      throw error;
    }
  }
  if (!ds) return <p className="dw-empty">Choose a dataset.</p>;
  const data = source ?? page?.data;
  const count = Math.min(GRID.visibleRows, Math.max(0, length - start));
  return (
    <section
      className={`dw-dataset ${className}`}
      aria-label="Dataset editor"
      style={
        {
          "--dw-grid-row-height": `${GRID.rowHeight}px`,
          "--dw-grid-column-width": `${GRID.columnWidth}px`,
        } as CSSProperties
      }
    >
      <header>
        <div>
          <h3>{ds.name}</h3>
          <small>
            {length.toLocaleString()} rows · {columns.length} columns ·{" "}
            {ds.kind === "source" && ds.query
              ? "Query result · read only"
              : ds.kind === "source" && !readOnly
                ? "Editable source"
                : "Derived · read only"}
          </small>
        </div>
      </header>
      {(error || info?.error) && <p role="alert">{error || info?.error}</p>}
      <div
        className="dw-grid"
        ref={scrollElement}
        onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
        style={{ height: GRID.viewportHeight, overflow: "auto" }}
      >
        <table
          aria-label={`${ds.name} data`}
          style={{
            minWidth: Math.max(
              GRID.minWidth,
              columns.length * GRID.columnWidth,
            ),
          }}
        >
          <thead>
            <tr>
              <th>#</th>
              {columns.map((c) => (
                <th key={c.id}>
                  {c.name}
                  <small>{c.type}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {start > 0 && (
              <tr aria-hidden="true">
                <td
                  colSpan={columns.length + 1}
                  style={{ height: start * GRID.rowHeight, padding: 0 }}
                />
              </tr>
            )}
            {Array.from({ length: count }, (_, n) => {
              const i = start + n,
                local = source ? i : i - (page?.offset ?? 0),
                rowId = data?.rowIds[local];
              return (
                <tr key={rowId ?? i}>
                  <td>{i + 1}</td>
                  {columns.map((c) => (
                    <td key={c.id}>
                      {source && !readOnly ? (
                        <EditableCell
                          label={`Row ${i + 1} ${c.name}`}
                          key={`${rowId}:${c.id}:${String(data?.values[c.id]?.[local])}`}
                          value={data?.values[c.id]?.[local]}
                          onCommit={(next) => commitCell(rowId, c.id, next)}
                        />
                      ) : rowId ? (
                        String(data?.values[c.id]?.[local] ?? "∅")
                      ) : (
                        "…"
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
            {length > start + count && (
              <tr aria-hidden="true">
                <td
                  colSpan={columns.length + 1}
                  style={{
                    height: (length - start - count) * GRID.rowHeight,
                    padding: 0,
                  }}
                />
              </tr>
            )}
          </tbody>
        </table>
        {!length && (
          <p className="dw-empty">
            {info?.error
              ? "Fix the pipeline to preview data."
              : "No rows in this dataset."}
          </p>
        )}
      </div>
    </section>
  );
}
