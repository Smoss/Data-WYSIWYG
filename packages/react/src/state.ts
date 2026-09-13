import {
  createDocument,
  type DashboardDocument,
  type ExecutionOptions,
} from "@data-wysiwyg/document";
import {
  EngineClient,
  type ExecutionResult,
  type WorkerFactory,
} from "@data-wysiwyg/worker";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
export interface ControlledProps {
  workerFactory?: WorkerFactory;
  executionOptions?: ExecutionOptions;
  value: DashboardDocument;
  onChange: (value: DashboardDocument) => void;
  className?: string;
}
/** Optional host-side state; no persistence or browser storage. */
export function useDashboardState(
  initial: DashboardDocument | (() => DashboardDocument) = createDocument,
) {
  const [value, onChange] = useState(initial);
  return { value, onChange };
}
const HISTORY_CAPACITY = 50;
export function useDocumentHistory(
  value: DashboardDocument,
  onChange: (doc: DashboardDocument) => void,
) {
  const session = useRef(0);
  const history = useRef<{
    past: DashboardDocument[];
    future: DashboardDocument[];
    expected: DashboardDocument;
  }>({ past: [], future: [], expected: value });
  const [, refresh] = useState(0);
  useLayoutEffect(() => {
    if (history.current.expected !== value) {
      session.current++;
      history.current = { past: [], future: [], expected: value };
      refresh((n) => n + 1);
    }
  }, [value]);
  const commit = (next: DashboardDocument) => {
    if (next === value) return;
    const h = history.current;
    h.past = [...h.past.slice(-(HISTORY_CAPACITY - 1)), value];
    h.future = [];
    h.expected = next;
    onChange(next);
    refresh((n) => n + 1);
  };
  const undo = () => {
    const h = history.current,
      next = h.past.pop();
    if (next) {
      h.future.push(value);
      h.expected = next;
      onChange(next);
      refresh((n) => n + 1);
    }
  };
  const redo = () => {
    const h = history.current,
      next = h.future.pop();
    if (next) {
      h.past.push(value);
      h.expected = next;
      onChange(next);
      refresh((n) => n + 1);
    }
  };
  return {
    session: session.current,
    commit,
    undo,
    redo,
    canUndo: history.current.past.length > 0,
    canRedo: history.current.future.length > 0,
  };
}
export function useEngine(
  value: DashboardDocument,
  factory?: WorkerFactory,
  options?: ExecutionOptions,
  enabled = true,
) {
  const client = useMemo(() => new EngineClient(factory), [factory]);
  const revision = useRef(0);
  const [state, setState] = useState<{
    result?: ExecutionResult;
    pending: boolean;
    error?: string;
  }>({ pending: true });
  useEffect(() => {
    if (!enabled) {
      client.cancel();
      return;
    }
    const rev = ++revision.current;
    setState({ pending: true });
    client.execute(value, options).then(
      (result) => {
        if (revision.current === rev) setState({ pending: false, result });
      },
      (e) => {
        if (revision.current === rev && e.name !== "AbortError")
          setState({ pending: false, error: e.message });
      },
    );
    return () => {
      revision.current++;
    };
  }, [value, client, options?.maxRows, enabled]);
  useEffect(() => () => client.dispose(), [client]);
  const cancel = useCallback(() => {
    revision.current++;
    client.cancel();
    setState({
      pending: false,
      error: "Processing cancelled. Edit the document to run again.",
    });
  }, [client]);
  return { ...state, client, cancel };
}
