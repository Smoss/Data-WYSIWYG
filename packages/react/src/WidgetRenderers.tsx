import type { Widget, WidgetResult } from "@data-wysiwyg/document";
import type { ReactElement, ReactNode } from "react";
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

export interface WidgetRendererProps {
  widget: Widget;
  result: WidgetResult;
  onFilter?: (filter: NonNullable<Widget["filter"]>) => void;
}
type ChartType =
  (typeof import("@data-wysiwyg/document").chartWidgetTypes)[number];
type ChartContext = {
  w: Widget;
  r: WidgetResult;
  axes: ReactNode;
  props: {
    data: WidgetResult["rows"];
    margin: { top: number; right: number; bottom: number; left: number };
  };
};
const chartRenderers = {
  bar: ({ w, axes, props }: ChartContext) => (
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
  ),
  line: ({ w, axes, props }: ChartContext) => (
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
  ),
  area: ({ w, axes, props }: ChartContext) => (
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
  ),
  scatter: ({ w, r, axes, props }: ChartContext) => (
    <ScatterChart margin={props.margin}>
      {axes}
      <Scatter
        name={w.title}
        data={r.rows}
        fill={w.color}
        isAnimationActive={false}
      />
    </ScatterChart>
  ),
} satisfies Record<ChartType, (context: ChartContext) => ReactElement>;
function CategoryFilterWidget({
  widget: w,
  result: r,
  onFilter,
}: WidgetRendererProps) {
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
}
function RangeFilterWidget({ widget: w, onFilter }: WidgetRendererProps) {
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
}
function KpiWidget({ widget: w, result: r }: WidgetRendererProps) {
  return (
    <div className="dw-kpi" style={{ color: w.color }}>
      {typeof r.rows[0].y === "number"
        ? r.rows[0].y.toLocaleString()
        : (r.rows[0].y ?? "—")}
      <small>{w.aggregate}</small>
    </div>
  );
}
function TableWidget({ result: r }: WidgetRendererProps) {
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
}
function ChartWidget({ widget: w, result: r }: WidgetRendererProps) {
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
        {chartRenderers[w.type as ChartType]({ w, r, axes, props })}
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

export const widgetRenderers = {
  bar: ChartWidget,
  line: ChartWidget,
  area: ChartWidget,
  scatter: ChartWidget,
  kpi: KpiWidget,
  table: TableWidget,
  "category-filter": CategoryFilterWidget,
  "range-filter": RangeFilterWidget,
} satisfies Record<
  Widget["type"],
  (props: WidgetRendererProps) => ReactElement
>;
