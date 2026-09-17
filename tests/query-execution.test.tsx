// @vitest-environment jsdom
import React, { StrictMode, type PropsWithChildren } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createQuerySession } from "../packages/react/src/queryState.js";
import { useQueryExecution } from "../packages/react/src/useQueryExecution.js";

afterEach(cleanup);
function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function setup(session = createQuerySession()) {
  const inputs = { query: {}, data: {}, connector: {}, maxRows: 100 };
  const view = renderHook(
    (value) =>
      useQueryExecution(session, "dataset", value, (input) => [
        input.query,
        input.data,
        input.connector,
      ]),
    {
      initialProps: inputs,
      wrapper: ({ children }: PropsWithChildren) => (
        <StrictMode>{children}</StrictMode>
      ),
    },
  );
  return { ...view, inputs, session };
}

it.each([
  "query",
  "data",
  "connector",
  "generation",
  "edit",
  "unmount",
] as const)(
  "discards results after %s changes and releases the pending run",
  async (change) => {
    const view = setup();
    const job = deferred();
    const commit = vi.fn();
    let running!: Promise<void>;
    act(() => {
      running = view.result.current.run(async ({ isCurrent }) => {
        await job.promise;
        if (isCurrent()) commit();
        return "Completed";
      });
    });
    expect(view.result.current.pending).toBe(true);
    if (change === "unmount") view.unmount();
    else if (change === "generation")
      act(() => {
        view.session.generation++;
        view.session.notify();
      });
    else if (change === "edit") act(() => view.result.current.invalidate());
    else view.rerender({ ...view.inputs, [change]: {} });
    await act(async () => {
      job.resolve();
      await running;
    });
    expect(commit).not.toHaveBeenCalled();
    expect(view.session.active.size).toBe(0);
    if (change !== "unmount") {
      expect(view.result.current.pending).toBe(false);
      expect(view.result.current.feedback).toEqual({});
    }
  },
);

it("uses updated non-invalidating inputs while a run is pending", async () => {
  const view = setup();
  const job = deferred();
  let running!: Promise<void>;
  act(() => {
    running = view.result.current.run(async ({ isCurrent }) => {
      await job.promise;
      expect(isCurrent()).toBe(true);
      return `Limit: ${view.result.current.latest.current.maxRows}`;
    });
  });
  view.rerender({ ...view.inputs, maxRows: 5 });
  await act(async () => {
    job.resolve();
    await running;
  });
  expect(view.result.current.feedback.notice).toBe("Limit: 5");
});

it("shares the dataset lock across remounts until obsolete work settles", async () => {
  const first = setup();
  const job = deferred();
  let running!: Promise<void>;
  act(() => {
    running = first.result.current.run(async () => {
      await job.promise;
      return undefined;
    });
  });
  first.unmount();
  const second = setup(first.session);
  const duplicate = vi.fn(async () => undefined);
  expect(second.result.current.pending).toBe(true);
  await act(async () => {
    await second.result.current.run(duplicate);
  });
  expect(duplicate).not.toHaveBeenCalled();
  await act(async () => {
    job.resolve();
    await running;
  });
  expect(second.result.current.pending).toBe(false);
  await act(async () => {
    await second.result.current.run(duplicate);
  });
  expect(duplicate).toHaveBeenCalledTimes(1);
});

it("suppresses obsolete failures and recovers from a current failure", async () => {
  const view = setup();
  const job = deferred();
  let running!: Promise<void>;
  act(() => {
    running = view.result.current.run(async () => {
      await job.promise;
      return undefined;
    });
  });
  act(() => view.result.current.invalidate());
  await act(async () => {
    job.reject(new Error("Obsolete"));
    await running;
  });
  expect(view.result.current.feedback).toEqual({});
  await act(async () => {
    await view.result.current.run(async () => {
      throw new Error("Current");
    });
  });
  expect(view.result.current.feedback.error).toBe("Current");
  expect(view.result.current.pending).toBe(false);
  await act(async () => {
    await view.result.current.run(async () => "Recovered");
  });
  expect(view.result.current.feedback).toEqual({ notice: "Recovered" });
});
