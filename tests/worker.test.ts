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
