import type {
  DashboardDocument,
  Widget,
  WidgetResult,
} from "@data-wysiwyg/document";
import {
  CANVAS_COLUMNS,
  isFilterWidgetType,
  MIN_WIDGET_HEIGHT,
  MIN_WIDGET_WIDTH,
} from "@data-wysiwyg/document";
import type { ExecutionResult } from "@data-wysiwyg/worker";
import { useRef } from "react";
import GridLayout, { useContainerWidth } from "react-grid-layout";
import { widgetRenderers } from "./WidgetRenderers.js";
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
  if (isFilterWidgetType(w.type)) {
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
  if (!isFilterWidgetType(w.type) && !r.rows.length)
    return <p className="dw-empty">No matching data.</p>;
  const Renderer = widgetRenderers[w.type];
  return <Renderer widget={w} result={r} onFilter={onFilter} />;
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
  const updateLayout: NonNullable<
    React.ComponentProps<typeof GridLayout>["onDragStop"]
  > = (layout) =>
    onChange?.({
      ...value,
      widgets: value.widgets.map((w) => {
        const l = layout.find((l) => l.i === w.id);
        return l ? { ...w, layout: { x: l.x, y: l.y, w: l.w, h: l.h } } : w;
      }),
    });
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
            minW: MIN_WIDGET_WIDTH,
            minH: MIN_WIDGET_HEIGHT,
          }))}
          gridConfig={{ cols: CANVAS_COLUMNS, rowHeight: 48, margin: [16, 16] }}
          dragConfig={{ enabled: !readOnly, handle: ".dw-drag" }}
          resizeConfig={{ enabled: !readOnly }}
          onDragStop={updateLayout}
          onResizeStop={updateLayout}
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
