// @vitest-environment jsdom
import React from "react";
import { afterEach, it, expect, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  renderHook,
  act,
  waitFor,
} from "@testing-library/react";
import { DatasetEditor } from "../packages/react/src/DatasetEditor.js";
import { ChartEditor } from "../packages/react/src/ChartEditor.js";
import {
  useDashboardState,
  useDocumentHistory,
  useEngine,
} from "../packages/react/src/state.js";
import { DataFrame } from "@data-wysiwyg/data";
import {
  createSource,
  createWidget,
  type DashboardDocument,
} from "@data-wysiwyg/document";
afterEach(cleanup);
function fixture(): DashboardDocument {
  const ds = createSource(
    "Sales",
    DataFrame.fromRecords([
      { region: "A", amount: 10 },
      { region: "B", amount: 20 },
    ]).toJSON(),
  );
  return {
    version: 1,
    datasets: [ds],
    widgets: [{ ...createWidget("bar", ds.id), x: "c0", y: "c1" }],
  };
}
it("coordinates standalone editors through the same host-owned state", () => {
  const initial = fixture();
  let latest = initial;
  function Host() {
    const { value, onChange } = useDashboardState(initial);
    latest = value;
    return (
      <>
        <DatasetEditor
          value={value}
          onChange={onChange}
          datasetId={value.datasets[0].id}
          client={{ page: vi.fn() } as never}
        />
        <ChartEditor
          value={value}
          onChange={onChange}
          widgetId={value.widgets[0].id}
          datasets={{}}
        />
      </>
    );
  }
  render(<Host />);
  const cell = screen.getByLabelText("Row 1 amount");
  fireEvent.change(cell, { target: { value: "42" } });
  fireEvent.blur(cell);
  expect(
    latest.datasets[0].kind === "source" &&
      latest.datasets[0].data.values.c1[0],
  ).toBe(42);
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "New title" },
  });
  expect(latest.widgets[0].title).toBe("New title");
  expect(
    latest.datasets[0].kind === "source" &&
      latest.datasets[0].data.values.c1[0],
  ).toBe(42);
});
it("undoes and redoes, then discards history on host replacement", () => {
  const initial = fixture();
  const { result, rerender } = renderHook(
    ({ replacement }: { replacement: DashboardDocument }) => {
      const state = useDashboardState(replacement);
      return {
        state,
        history: useDocumentHistory(state.value, state.onChange),
      };
    },
    { initialProps: { replacement: initial } },
  );
  const next = { ...initial, widgets: [] };
  act(() => result.current.history.commit(next));
  expect(result.current.history.canUndo).toBe(true);
  act(() => result.current.history.undo());
  expect(result.current.state.value).toBe(initial);
  act(() => result.current.history.redo());
  expect(result.current.state.value).toBe(next);
  act(() => result.current.state.onChange(fixture()));
  expect(result.current.history.canUndo).toBe(false);
  expect(result.current.history.canRedo).toBe(false);
  rerender({ replacement: initial });
});
it("virtualizes a large dataset and rejects invalid edits without changing host state", () => {
  const source = createSource(
    "Large",
    DataFrame.fromRecords(
      Array.from({ length: 1000 }, (_, i) => ({ amount: i })),
    ).toJSON(),
  );
  const value: DashboardDocument = {
    version: 1,
    datasets: [source],
    widgets: [],
  };
  const onChange = vi.fn();
  render(
    <DatasetEditor
      value={value}
      onChange={onChange}
      datasetId={source.id}
      client={{ page: vi.fn() } as never}
    />,
  );
  expect(screen.getAllByRole("textbox").length).toBeLessThan(25);
  const cell = screen.getByLabelText("Row 1 amount");
  fireEvent.change(cell, { target: { value: "bad" } });
  fireEvent.blur(cell);
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("Cannot convert");
});
it("cancels and suppresses stale engine results after document replacement", async () => {
  class Fake {
    onmessage?: (e: { data: unknown }) => void;
    onerror?: () => void;
    messages: { id: number }[] = [];
    terminate = vi.fn();
    postMessage(m: { id: number }) {
      this.messages.push(m);
    }
    reply() {
      this.onmessage?.({
        data: {
          id: this.messages[0].id,
          ok: true,
          value: { datasets: {}, widgets: {} },
        },
      });
    }
  }
  const workers: Fake[] = [];
  const factory = () => {
    const w = new Fake();
    workers.push(w);
    return w as unknown as Worker;
  };
  const { result, rerender } = renderHook(
    ({ value }) => useEngine(value, factory),
    { initialProps: { value: fixture() } },
  );
  rerender({ value: fixture() });
  expect(workers[0].terminate).toHaveBeenCalled();
  act(() => workers[0].reply());
  expect(result.current.pending).toBe(true);
  act(() => workers[1].reply());
  await waitFor(() => expect(result.current.pending).toBe(false));
});

it("keeps the prepared worker when the host changes presentation", async () => {
  class Fake {
    onmessage?: (event: { data: unknown }) => void;
    messages: { id: number }[] = [];
    terminate = vi.fn();
    postMessage(message: { id: number }) {
      this.messages.push(message);
    }
  }
  const workers: Fake[] = [];
  const factory = () => {
    const worker = new Fake();
    workers.push(worker);
    return worker as unknown as Worker;
  };
  const value = fixture();
  const output = { datasets: {}, widgets: {} };
  const { result, rerender, unmount } = renderHook(
    ({ value }) => useEngine(value, factory),
    { initialProps: { value } },
  );
  act(() =>
    workers[0].onmessage?.({
      data: { id: workers[0].messages[0].id, ok: true, value: output },
    }),
  );
  await waitFor(() => expect(result.current.pending).toBe(false));
  rerender({
    value: {
      ...value,
      widgets: value.widgets.map((w) => ({
        ...w,
        title: "Renamed",
        color: "#000000",
      })),
    },
  });
  await waitFor(() => expect(result.current.pending).toBe(false));
  expect(result.current.result).toBe(output);
  expect(workers).toHaveLength(1);
  expect(workers[0].messages).toHaveLength(1);
  expect(workers[0].terminate).not.toHaveBeenCalled();
  unmount();
  expect(workers[0].terminate).toHaveBeenCalled();
});

it("upload actions do not submit a surrounding host form", async () => {
  const { FileUpload } = await import("../packages/react/src/Upload");
  const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <form onSubmit={submit}>
      <FileUpload value={fixture()} onChange={() => {}} />
    </form>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Upload dataset" }));
  expect(submit).not.toHaveBeenCalled();
});

it.each(["select", "group"] as const)(
  "appending select-all preserves %s output order inside a host form",
  async (kind) => {
    const { PipelineEditor } =
      await import("../packages/react/src/PipelineEditor");
    const { executeDocument } = await import("@data-wysiwyg/document");
    const source = createSource(
      "Source",
      DataFrame.fromRecords([{ a: 1, b: 2 }]).toJSON(),
    );
    const step =
      kind === "select"
        ? { id: "first", kind, columns: ["c1", "c0"] }
        : { id: "first", kind, keys: ["c1", "c0"], aggregates: [] };
    const derived = {
      id: "derived",
      name: "Derived",
      kind: "derived" as const,
      sourceId: source.id,
      steps: [step],
    };
    const value: DashboardDocument = {
      version: 1,
      datasets: [source, derived],
      widgets: [],
    };
    const change = vi.fn();
    const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={submit}>
        <PipelineEditor
          value={value}
          onChange={change}
          datasetId={derived.id}
          datasets={{}}
        />
      </form>,
    );
    fireEvent.change(screen.getByLabelText("Add transformation"), {
      target: { value: "select" },
    });
    const next = change.mock.calls[0][0];
    expect(
      executeDocument(next)
        .frames.get(derived.id)
        ?.columns.map((c) => c.id),
    ).toEqual(["c1", "c0"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove step 1" }));
    expect(change).toHaveBeenCalledTimes(2);
    expect(submit).not.toHaveBeenCalled();
  },
);
