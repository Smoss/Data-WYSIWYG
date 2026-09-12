import { useRef } from "react";
import GridLayout, { useContainerWidth } from "react-grid-layout";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  DashboardDocument,
  Widget,
  WidgetResult,
} from "@data-wysiwyg/document";
import type { ExecutionResult } from "@data-wysiwyg/worker";
export function WidgetView({
  widget: w,
  result: r,
  onFilter,
}: {
  widget: Widget;
  result?: WidgetResult;
  onFilter?: (filter: NonNullable<Widget["filter"]>) => void;
}) {
  // Keep filter controls mounted while new chart results are computed so typing
  // and keyboard focus survive a worker revision. Only reuse matching bindings.
  const lastFilter = useRef<{ binding: string; result: WidgetResult } | null>(
    null,
  );
  const binding = JSON.stringify([w.datasetId, w.type, w.filter?.column]);
  if (w.type.includes("filter")) {
    if (r) lastFilter.current = { binding, result: r };
    else if (lastFilter.current?.binding === binding)
      r = lastFilter.current.result;
  }
  if (!r)
    return (
      <p className="dw-empty" role="status">
        Preparing data…
      </p>
    );
  if (r.error)
    return (
      <p className="dw-widget-error" role="alert">
        {r.error}
      </p>
    );
  if (w.type === "category-filter")
    return (
      <label className="dw-filter">
        Select value
        <select
          aria-label={`${w.title} value`}
          value={
            w.filter?.value === undefined ? "" : JSON.stringify(w.filter.value)
          }
          onChange={(e) =>
            onFilter?.({
              ...w.filter!,
              value:
                e.target.value === "" ? undefined : JSON.parse(e.target.value),
            })
          }
        >
          <option value="">All values</option>
          {r.rows.map((row) => (
            <option
              key={JSON.stringify(row.value)}
              value={JSON.stringify(row.value)}
            >
              {String(row.value ?? "(missing)")}
            </option>
          ))}
        </select>
      </label>
    );
  if (w.type === "range-filter")
    return (
      <div className="dw-filter">
        <label>
          Minimum
          <input
            type="number"
            aria-label={`${w.title} minimum`}
            value={w.filter?.min ?? ""}
            onChange={(e) =>
              onFilter?.({
                ...w.filter!,
                min: e.target.value === "" ? undefined : Number(e.target.value),
              })
            }
          />
        </label>
        <label>
          Maximum
          <input
            type="number"
            aria-label={`${w.title} maximum`}
            value={w.filter?.max ?? ""}
            onChange={(e) =>
              onFilter?.({
                ...w.filter!,
                max: e.target.value === "" ? undefined : Number(e.target.value),
              })
            }
          />
        </label>
      </div>
    );
  if (!r.rows.length) return <p className="dw-empty">No matching data.</p>;
  if (w.type === "kpi")
    return (
      <div className="dw-kpi" style={{ color: w.color }}>
        {typeof r.rows[0].y === "number"
          ? r.rows[0].y.toLocaleString()
          : (r.rows[0].y ?? "—")}
        <small>{w.aggregate}</small>
      </div>
    );
  if (w.type === "table")
    return (
      <div className="dw-widget-table">
        <table>
          <thead>
            <tr>
              {r.columns.map((c) => (
                <th key={c.id}>{c.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.rows.map((row, i) => (
              <tr key={i}>
                {r.columns.map((c) => (
                  <td key={c.id}>{String(row[c.id] ?? "∅")}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {r.total > r.rows.length && (
          <small>
            Showing {r.rows.length} of {r.total.toLocaleString()} rows. Open the
            dataset editor for all rows.
          </small>
        )}
      </div>
    );
  const axes = (
    <>
      <CartesianGrid strokeDasharray="3 3" vertical={false} />
      <XAxis
        dataKey="x"
        type={w.type === "scatter" ? "number" : "category"}
        tick={{ fontSize: 11 }}
        label={{ value: w.xLabel, position: "insideBottom", offset: -8 }}
      />
      <YAxis
        dataKey={w.type === "scatter" ? "y" : undefined}
        tick={{ fontSize: 11 }}
        label={{ value: w.yLabel, angle: -90, position: "insideLeft" }}
      />
      <Tooltip />
      {w.legend && <Legend />}
    </>
  );
  const props = {
    data: r.rows,
    margin: { top: 10, right: 15, bottom: 20, left: 0 },
  };
  return (
    <div
      className="dw-chart"
      role="img"
      aria-label={`${w.type} chart: ${w.title}, ${r.rows.length} marks`}
    >
      <ResponsiveContainer width="100%" height="100%" minHeight={80}>
        {w.type === "bar" ? (
          <BarChart {...props}>
            {axes}
            <Bar
              dataKey="y"
              name={w.title}
              fill={w.color}
              isAnimationActive={false}
              radius={[3, 3, 0, 0]}
            />
          </BarChart>
        ) : w.type === "line" ? (
          <LineChart {...props}>
            {axes}
            <Line
              dataKey="y"
              name={w.title}
              stroke={w.color}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        ) : w.type === "area" ? (
          <AreaChart {...props}>
            {axes}
            <Area
              dataKey="y"
              name={w.title}
              stroke={w.color}
              fill={w.color}
              fillOpacity={0.18}
              isAnimationActive={false}
            />
          </AreaChart>
        ) : (
          <ScatterChart margin={props.margin}>
            {axes}
            <Scatter
              name={w.title}
              data={r.rows}
              fill={w.color}
              isAnimationActive={false}
            />
          </ScatterChart>
        )}
      </ResponsiveContainer>
      {r.sampled && (
        <small className="dw-sampled">
          Sampled {r.rows.length.toLocaleString()} of {r.total.toLocaleString()}{" "}
          marks
        </small>
      )}
    </div>
  );
}
export function DashboardCanvas({
  value,
  result,
  onChange,
  selected,
  onSelect,
  readOnly = false,
}: {
  value: DashboardDocument;
  result?: ExecutionResult;
  onChange?: (doc: DashboardDocument) => void;
  selected?: string;
  onSelect?: (id: string) => void;
  readOnly?: boolean;
}) {
  const { width, containerRef, mounted } = useContainerWidth();
  return (
    <div className="dw-canvas" ref={containerRef} aria-label="Dashboard canvas">
      {!value.widgets.length && (
        <div className="dw-canvas-empty">
          <span>＋</span>
          <h2>Your data, made visual</h2>
          <p>Upload a dataset, then add a chart or table.</p>
        </div>
      )}
      {mounted && (
        <GridLayout
          width={width}
          layout={value.widgets.map((w) => ({
            i: w.id,
            ...w.layout,
            minW: 1,
            minH: 2,
          }))}
          gridConfig={{ cols: 12, rowHeight: 48, margin: [16, 16] }}
          dragConfig={{ enabled: !readOnly, handle: ".dw-drag" }}
          resizeConfig={{ enabled: !readOnly }}
          onDragStop={(layout) =>
            onChange?.({
              ...value,
              widgets: value.widgets.map((w) => {
                const l = layout.find((l) => l.i === w.id);
                return l
                  ? { ...w, layout: { x: l.x, y: l.y, w: l.w, h: l.h } }
                  : w;
              }),
            })
          }
          onResizeStop={(layout) =>
            onChange?.({
              ...value,
              widgets: value.widgets.map((w) => {
                const l = layout.find((l) => l.i === w.id);
                return l
                  ? { ...w, layout: { x: l.x, y: l.y, w: l.w, h: l.h } }
                  : w;
              }),
            })
          }
        >
          {value.widgets.map((w) => (
            <section
              className={`dw-widget ${selected === w.id ? "is-selected" : ""}`}
              key={w.id}
              onClick={() => onSelect?.(w.id)}
            >
              <header className={readOnly ? "" : "dw-drag"}>
                {readOnly ? (
                  <strong>{w.title}</strong>
                ) : (
                  <button
                    type="button"
                    className="dw-widget-title"
                    aria-label={`Select ${w.title}`}
                    onClick={() => onSelect?.(w.id)}
                  >
                    {w.title}
                  </button>
                )}
                <small>{w.type}</small>
              </header>
              <div className="dw-widget-body">
                <WidgetView
                  widget={w}
                  result={result?.widgets[w.id]}
                  onFilter={(filter) =>
                    onChange?.({
                      ...value,
                      widgets: value.widgets.map((v) =>
                        v.id === w.id ? { ...v, filter } : v,
                      ),
                    })
                  }
                />
              </div>
            </section>
          ))}
        </GridLayout>
      )}
    </div>
  );
}
