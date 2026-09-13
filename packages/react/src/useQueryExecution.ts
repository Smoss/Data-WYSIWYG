import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { QuerySession } from "./queryState.js";

type Feedback = { error?: string; notice?: string };
export interface QueryRun {
  generation: number;
  isCurrent: () => boolean;
}
export function useQueryGeneration(session: QuerySession) {
  return useSyncExternalStore(
    session.subscribe,
    () => session.generation,
    () => 0,
  );
}

/** Editors retain their committed inputs here, including synchronous local edits. */
export function useQueryExecution<T>(
  session: QuerySession,
  datasetId: string,
  inputs: T,
  invalidationKeys: (inputs: T) => readonly unknown[],
) {
  const generation = useQueryGeneration(session);
  const pending = useSyncExternalStore(
    session.subscribe,
    () => session.active.has(datasetId),
    () => false,
  );
  const latest = useRef(inputs);
  const lifecycle = useRef({
    mounted: false,
    token: 0,
    session,
    datasetId,
    generation,
  });
  const [feedback, setFeedback] = useState<Feedback>({});
  function invalidate() {
    lifecycle.current.token++;
    setFeedback({});
  }
  useLayoutEffect(() => {
    const previous = lifecycle.current;
    const oldKeys = invalidationKeys(latest.current);
    const newKeys = invalidationKeys(inputs);
    if (
      previous.session !== session ||
      previous.datasetId !== datasetId ||
      previous.generation !== generation ||
      oldKeys.length !== newKeys.length ||
      oldKeys.some((key, index) => !Object.is(key, newKeys[index]))
    )
      invalidate();
    latest.current = inputs;
    Object.assign(previous, { session, datasetId, generation });
  });
  useLayoutEffect(() => {
    lifecycle.current.mounted = true;
    return () => {
      lifecycle.current.mounted = false;
      lifecycle.current.token++;
    };
  }, []);

  async function run(work: (run: QueryRun) => Promise<string | undefined>) {
    if (!lifecycle.current.mounted || session.active.has(datasetId)) return;
    const token = ++lifecycle.current.token;
    const startedGeneration = session.generation;
    const isCurrent = () =>
      lifecycle.current.mounted &&
      lifecycle.current.token === token &&
      lifecycle.current.session === session &&
      lifecycle.current.datasetId === datasetId &&
      session.generation === startedGeneration;
    session.active.add(datasetId);
    session.notify();
    setFeedback({});
    try {
      const notice = await work({ generation: startedGeneration, isCurrent });
      if (isCurrent()) setFeedback({ notice });
    } catch (error) {
      if (isCurrent())
        setFeedback({
          error: error instanceof Error ? error.message : String(error),
        });
    } finally {
      // Keep the dataset locked until the original work settles, even if obsolete.
      session.active.delete(datasetId);
      session.notify();
    }
  }
  return { latest, generation, pending, feedback, invalidate, run };
}
