// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { Request, Response } from "../packages/worker/src/protocol";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  act,
  waitFor,
} from "@testing-library/react";
import { DataFrame, type Step } from "@data-wysiwyg/data";
import {
  createSource,
  createWidget,
  type DashboardDocument,
  type WidgetResult,
} from "@data-wysiwyg/document";
import { DatasetEditor } from "../packages/react/src/DatasetEditor";
import { PipelineEditor } from "../packages/react/src/PipelineEditor";
import { FileUpload } from "../packages/react/src/Upload";
import { DashboardCanvas, WidgetView } from "../packages/react/src/Canvas";
type GridProps = {
  children: ReactNode;
  onDragStop: (
    layout: { i: string; x: number; y: number; w: number; h: number }[],
  ) => void;
  onResizeStop: GridProps["onDragStop"];
};
const grid = vi.hoisted(() => ({ props: {} as GridProps }));
vi.mock("../packages/react/node_modules/react-grid-layout", () => ({
  default: (props: GridProps) => {
    grid.props = props;
    return <div>{props.children}</div>;
  },
  useContainerWidth: () => ({ width: 900, containerRef: null, mounted: true }),
}));
afterEach(cleanup);
function fixture(): DashboardDocument {
  const source = createSource(
    "Sales",
    DataFrame.fromRecords([
      { region: "A", amount: 10 },
      { region: "B", amount: 20 },
    ]).toJSON(),
  );
  return { version: 1, datasets: [source], widgets: [] };
}
it("restores rejected cell input, ignores unchanged values, and clears to null", () => {
  const value = fixture(),
    change = vi.fn();
  render(
    <DatasetEditor
      value={value}
      onChange={change}
      datasetId={value.datasets[0].id}
      client={{ page: vi.fn() } as never}
    />,
  );
  const cell = screen.getByLabelText("Row 1 amount") as HTMLInputElement;
  fireEvent.blur(cell);
  expect(change).not.toHaveBeenCalled();
  fireEvent.change(cell, { target: { value: "bad" } });
  fireEvent.blur(cell);
  expect(cell.value).toBe("10");
  expect(change).not.toHaveBeenCalled();
  fireEvent.change(cell, { target: { value: "" } });
  cell.focus();
  fireEvent.keyDown(cell, { key: "Enter" });
  expect(change.mock.calls[0][0].datasets[0].data.values.c1[0]).toBeNull();
});
it("keeps a focused filter mounted during refresh and resets it for a different binding", () => {
  const widget = {
    ...createWidget("range-filter", "d"),
    filter: { column: "c0", min: 2 },
  };
  const result: WidgetResult = {
    rows: [],
    columns: [],
    total: 0,
    sampled: false,
  };
  const { rerender } = render(<WidgetView widget={widget} result={result} />);
  const minimum = screen.getByLabelText(`${widget.title} minimum`);
  minimum.focus();
  rerender(<WidgetView widget={widget} />);
  expect(screen.getByLabelText(`${widget.title} minimum`)).toBe(minimum);
  expect(document.activeElement).toBe(minimum);
  rerender(<WidgetView widget={{ ...widget, datasetId: "other" }} />);
  expect(screen.getByRole("status").textContent).toContain("Preparing");
});
it("renders empty category options and nonfilter empty states separately", () => {
  const result: WidgetResult = {
    rows: [],
    columns: [],
    total: 0,
    sampled: false,
  };
  const { rerender } = render(
    <WidgetView
      widget={{
        ...createWidget("category-filter", "d"),
        filter: { column: "c0" },
      }}
      result={result}
    />,
  );
  expect(screen.getByRole("option").textContent).toBe("All values");
  rerender(<WidgetView widget={createWidget("table", "d")} result={result} />);
  expect(screen.getByText("No matching data.")).toBeTruthy();
});
it("applies the same layout update for dragging and resizing", () => {
  const value = fixture();
  value.widgets = [createWidget("table", value.datasets[0].id)];
  const change = vi.fn();
  render(<DashboardCanvas value={value} onChange={change} />);
  expect(Object.keys(grid.props)).toContain("onDragStop");
  expect(grid.props.onDragStop).toBe(grid.props.onResizeStop);
  const layout = [{ i: value.widgets[0].id, x: 2, y: 3, w: 4, h: 6 }];
  act(() => grid.props.onDragStop(layout));
  act(() => grid.props.onResizeStop(layout));
  expect(change.mock.calls[0][0]).toEqual(change.mock.calls[1][0]);
  expect(change.mock.calls[0][0].widgets[0].layout).toEqual({
    x: 2,
    y: 3,
    w: 4,
    h: 6,
  });
});
it.each(["select", "filter", "sort", "derive", "group", "join"] as const)(
  "creates a usable default %s step and supports reordering",
  (kind) => {
    const value = fixture();
    const derived = {
      id: "derived",
      name: "Prepared",
      kind: "derived" as const,
      sourceId: value.datasets[0].id,
      steps: [] as Step[],
    };
    value.datasets.push(derived);
    const change = vi.fn();
    const { rerender } = render(
      <PipelineEditor
        value={value}
        onChange={change}
        datasetId={derived.id}
        datasets={{}}
      />,
    );
    fireEvent.change(screen.getByLabelText("Add transformation"), {
      target: { value: kind },
    });
    const next = change.mock.calls[0][0] as DashboardDocument;
    const nextDerived = next.datasets[1];
    expect(nextDerived.kind).toBe("derived");
    if (nextDerived.kind !== "derived") throw Error();
    const step = nextDerived.steps[0];
    expect(step.kind).toBe(kind);
    if (step.kind === "select") expect(step.columns).toEqual(["c0", "c1"]);
    if (step.kind === "derive") expect(step.column.type).toBe("number");
    if (step.kind === "group") expect(step.aggregates[0].op).toBe("count");
    if (step.kind === "join") expect(step.datasetId).toBe(value.datasets[0].id);
    nextDerived.steps.push({ id: "second", kind: "select", columns: ["c0"] });
    rerender(
      <PipelineEditor
        value={next}
        onChange={change}
        datasetId={derived.id}
        datasets={{}}
      />,
    );
    fireEvent.click(screen.getByLabelText("Move step 1 down"));
    expect(
      change.mock.lastCall?.[0].datasets[1].steps.map((s: Step) => s.id),
    ).toEqual(["second", step.id]);
    expect(nextDerived.steps[0].id).toBe(step.id);
  },
);
it("ignores a preview response after upload cancellation", async () => {
  const messages: Request[] = [];
  const worker = {
    postMessage: vi.fn((m: Request) => messages.push(m)),
    terminate: vi.fn(),
    onmessage: undefined as ((event: { data: Response }) => void) | undefined,
  };
  const value = fixture();
  const change = vi.fn();
  render(
    <FileUpload
      value={value}
      onChange={change}
      workerFactory={() => worker as unknown as Worker}
    />,
  );
  const file = { name: "sales.csv", text: async () => "amount\n1" };
  fireEvent.change(screen.getByLabelText("Upload dataset"), {
    target: { files: [file] },
  });
  await waitFor(() => expect(messages).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  act(() =>
    worker.onmessage!({
      data: {
        id: messages[0].id,
        ok: true,
        value: DataFrame.fromRecords([{ amount: 1 }]).toJSON(),
      },
    }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(change).not.toHaveBeenCalled();
  expect(worker.terminate).toHaveBeenCalled();
});
