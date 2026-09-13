import { dataTypes, binaryOps, functionNames, functionDefinitions, aggregateOps, aggregateDefinitions, joinModes, stepKinds } from "@data-wysiwyg/data";
import type { DatasetInfo } from "@data-wysiwyg/worker";
import type { Widget, WidgetType } from "@data-wysiwyg/document";
import { useEngine, type ControlledProps } from "./state.js";
import { ColumnSelect } from "./PipelineEditor.js";
export interface ChartEditorProps extends ControlledProps {
  widgetId: string;
  datasets?: Record<string, DatasetInfo>;
}
export const widgetTypes: WidgetType[] = [
  "bar",
  "line",
  "area",
  "scatter",
  "kpi",
  "table",
  "category-filter",
  "range-filter",
];
export function ChartEditor({
  value,
  onChange,
  widgetId,
  datasets,
  className = "",
  workerFactory,
  executionOptions,
}: ChartEditorProps) {
  const ownEngine = useEngine(
    value,
    workerFactory,
    executionOptions,
    !datasets,
  );
  datasets = datasets ?? ownEngine.result?.datasets ?? {};
  const w = value.widgets.find((w) => w.id === widgetId);
  if (!w) return <p className="dw-empty">Select a widget to configure it.</p>;
  const ds = value.datasets.find((d) => d.id === w.datasetId),
    columns =
      datasets[w.datasetId]?.columns ??
      (ds?.kind === "source" ? ds.data.columns : []);
  const change = (patch: Partial<Widget>) =>
    onChange({
      ...value,
      widgets: value.widgets.map((v) =>
        v.id === w.id ? { ...w, ...patch } : v,
      ),
    });
  return (
    <section
      className={`dw-inspector ${className}`}
      aria-label="Chart inspector"
    >
      <h3>Widget settings</h3>
      <label>
        Title
        <input
          value={w.title}
          onChange={(e) => change({ title: e.target.value })}
        />
      </label>
      <label>
        Widget type
        <select
          value={w.type}
          onChange={(e) => change({ type: e.target.value as WidgetType })}
        >
          {widgetTypes.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label>
        Dataset
        <select
          value={w.datasetId}
          onChange={(e) =>
            change({
              datasetId: e.target.value,
              x: undefined,
              y: undefined,
              filter: undefined,
            })
          }
        >
          <option value="">Choose dataset</option>
          {value.datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      {w.type.includes("filter") ? (
        <ColumnSelect
          label="Filter column"
          columns={
            w.type === "range-filter"
              ? columns.filter((c) => c.type === "number")
              : columns
          }
          value={w.filter?.column}
          onChange={(column) => change({ filter: { column } })}
        />
      ) : (
        w.type !== "table" && (
          <>
            {w.type !== "kpi" && (
              <ColumnSelect
                label="X field"
                columns={columns}
                value={w.x}
                onChange={(x) => change({ x })}
              />
            )}
            <ColumnSelect
              label="Y field"
              columns={columns}
              value={w.y}
              optional={w.aggregate === "count"}
              onChange={(y) => change({ y: y || undefined })}
            />
            <label>
              Aggregation
              <select
                value={w.aggregate ?? "none"}
                onChange={(e) =>
                  change({ aggregate: e.target.value as Widget["aggregate"] })
                }
              >
                {["none", "count", "sum", "mean", "min", "max"].map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <label>
              Color
              <input
                type="color"
                value={w.color}
                onChange={(e) => change({ color: e.target.value })}
              />
            </label>
            <label>
              X axis label
              <input
                value={w.xLabel}
                onChange={(e) => change({ xLabel: e.target.value })}
              />
            </label>
            <label>
              Y axis label
              <input
                value={w.yLabel}
                onChange={(e) => change({ yLabel: e.target.value })}
              />
            </label>
            <label className="dw-inline">
              <input
                type="checkbox"
                checked={w.legend}
                onChange={(e) => change({ legend: e.target.checked })}
              />
              Show legend
            </label>
            <label className="dw-inline">
              <input
                type="checkbox"
                checked={!!w.sample}
                onChange={(e) =>
                  change({ sample: e.target.checked ? 5000 : undefined })
                }
              />
              Allow sampling to 5,000 marks
            </label>
          </>
        )
      )}
      <fieldset>
        <legend>Position & size</legend>
        <div className="dw-position">
          {(["x", "y", "w", "h"] as const).map((k) => (
            <label key={k}>
              {{ x: "Column", y: "Row", w: "Width", h: "Height" }[k]}
              <input
                aria-label={`Widget ${k}`}
                type="number"
                value={w.layout[k]}
                min={k === "w" ? 1 : k === "h" ? 2 : 0}
                max={
                  k === "x"
                    ? 12 - w.layout.w
                    : k === "w"
                      ? 12 - w.layout.x
                      : undefined
                }
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (!Number.isInteger(n)) return;
                  const layout = { ...w.layout, [k]: n };
                  if (
                    layout.x >= 0 &&
                    layout.y >= 0 &&
                    layout.w >= 1 &&
                    layout.h >= 2 &&
                    layout.x + layout.w <= 12
                  )
                    change({ layout });
                }}
              />
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
}
