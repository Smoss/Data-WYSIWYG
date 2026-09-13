import { it, expect } from "vitest";
import { EngineClient } from "@data-wysiwyg/worker";
import { createDocument } from "@data-wysiwyg/document";
class FakeWorker {
  onmessage?: (e: { data: unknown }) => void;
  onerror?: (e: { message: string }) => void;
  terminated = false;
  messages: { id: number }[] = [];
  postMessage(message: { id: number }) {
    this.messages.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  reply(value: unknown, id = this.messages[0].id) {
    this.onmessage?.({ data: { id, ok: true, value } });
  }
}
it("terminates cancelled work and ignores late results from the previous worker", async () => {
  const workers: FakeWorker[] = [];
  const client = new EngineClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as Worker;
  });
  const first = client.execute(createDocument());
  const rejected = expect(first).rejects.toMatchObject({ name: "AbortError" });
  const second = client.execute(createDocument());
  await rejected;
  expect(workers[0].terminated).toBe(true);
  workers[0].reply({ datasets: { old: {} }, widgets: {} });
  workers[1].reply({ datasets: {}, widgets: {} });
  expect(await second).toEqual({ datasets: {}, widgets: {} });
  client.dispose();
});
it("rejects pending requests on worker errors and can restart", async () => {
  const workers: FakeWorker[] = [];
  const client = new EngineClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as Worker;
  });
  const request = client.execute(createDocument());
  const rejected = expect(request).rejects.toThrow("load failed");
  workers[0].onerror?.({ message: "load failed" });
  await rejected;
  const next = client.execute(createDocument());
  workers[1].reply({ datasets: {}, widgets: {} });
  await expect(next).resolves.toEqual({ datasets: {}, widgets: {} });
  client.dispose();
});

it("reuses frames for presentation and widget queries while keeping pages available", async () => {
  const { DataFrame } = await import("@data-wysiwyg/data");
  const { createSource, createWidget } = await import("@data-wysiwyg/document");
  const workers: FakeWorker[] = [];
  const client = new EngineClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  });
  const source = createSource(
    "Source",
    DataFrame.fromRecords([{ x: 1 }]).toJSON(),
  );
  const widget = createWidget("table", source.id);
  const doc = { ...createDocument(), datasets: [source], widgets: [widget] };
  const output = {
    datasets: { [source.id]: { columns: [], length: 1 } },
    widgets: {},
  };
  const first = client.execute(doc);
  workers[0].reply(output);
  await first;
  const styled = {
    ...doc,
    datasets: [{ ...source, name: "Renamed" }],
    widgets: [
      {
        ...widget,
        title: "New",
        color: "#000000",
        layout: { ...widget.layout, y: 5 },
      },
    ],
  };
  expect(await client.execute(styled)).toBe(output);
  const queryDraft = {
    ...styled,
    datasets: styled.datasets.map((ds) => ({
      ...ds,
      query: {
        kind: "sql" as const,
        connectionId: "db",
        sql: "SELECT x FROM source",
      },
    })),
  };
  expect(await client.execute(queryDraft)).toBe(output);
  expect(workers[0].messages).toHaveLength(1);
  const page = client.page(source.id, 0);
  const filtered = {
    ...styled,
    widgets: [
      ...styled.widgets,
      {
        ...createWidget("range-filter", source.id),
        filter: { column: "c0", min: 1 },
      },
    ],
  };
  const next = client.execute(filtered);
  expect(workers).toHaveLength(1);
  expect(workers[0].terminated).toBe(false);
  expect(workers[0].messages[2]).toMatchObject({
    kind: "evaluate",
    widgets: filtered.widgets,
  });
  expect(workers[0].messages[2]).not.toHaveProperty("document");
  workers[0].reply(
    { columns: [], rowIds: [], values: {} },
    workers[0].messages[1].id,
  );
  await expect(page).resolves.toHaveProperty("rowIds");
  workers[0].reply(output, workers[0].messages[2].id);
  expect((await next).datasets).toBe(output.datasets);
  client.dispose();
});

it("regenerates after source, pipeline, limit changes and explicit cancellation", async () => {
  const { DataFrame } = await import("@data-wysiwyg/data");
  const { createSource, editSourceCell } =
    await import("@data-wysiwyg/document");
  const workers: FakeWorker[] = [];
  const client = new EngineClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  });
  const source = createSource(
    "Source",
    DataFrame.fromRecords([{ x: 1 }]).toJSON(),
  );
  let doc = { ...createDocument(), datasets: [source] };
  async function execute(options?: { maxRows: number }) {
    const previous = workers.length;
    const pending = client.execute(doc, options);
    expect(workers).toHaveLength(previous + 1);
    expect(workers.at(-1)!.messages[0]).toMatchObject({
      kind: "execute",
      document: doc,
    });
    workers.at(-1)!.reply({ datasets: {}, widgets: {} });
    await pending;
  }
  await execute();
  doc = editSourceCell(doc, source.id, "r0", "c0", 2);
  await execute();
  doc = {
    ...doc,
    datasets: [
      ...doc.datasets,
      {
        id: "derived",
        name: "Derived",
        kind: "derived",
        sourceId: source.id,
        steps: [],
      },
    ],
  };
  await execute();
  doc = {
    ...doc,
    datasets: doc.datasets.map((d) =>
      d.kind === "derived"
        ? {
            ...d,
            steps: [
              { id: "sort", kind: "sort", column: "c0", descending: true },
            ],
          }
        : d,
    ),
  };
  await execute();
  await execute({ maxRows: 10 });
  client.cancel();
  await execute({ maxRows: 10 });
  client.dispose();
});

it("supersedes widget queries without losing frames and ignores their late results", async () => {
  const { createWidget } = await import("@data-wysiwyg/document");
  const worker = new FakeWorker();
  const client = new EngineClient(() => worker as unknown as Worker);
  const doc = createDocument();
  const initial = client.execute(doc);
  const result = { datasets: {}, widgets: {} };
  worker.reply(result);
  await initial;
  const query = client.execute({
    ...doc,
    widgets: [createWidget("table", "missing")],
  });
  const rejected = expect(query).rejects.toMatchObject({ name: "AbortError" });
  expect(await client.execute(doc)).toBe(result);
  await rejected;
  worker.reply({ datasets: {}, widgets: { stale: {} } }, worker.messages[1].id);
  expect(await client.execute(doc)).toBe(result);
  expect(worker.terminated).toBe(false);
  client.dispose();
});
