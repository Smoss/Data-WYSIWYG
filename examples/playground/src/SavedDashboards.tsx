import { useEffect, useRef, useState } from "react";
import {
  fromDashboardRecords,
  toDashboardRecords,
  type DashboardDocument,
} from "@data-wysiwyg/document";
import { createHttpDashboardStore } from "./storage";

const store = createHttpDashboardStore();
export function useSavedDashboard(
  value: DashboardDocument,
  onChange: (doc: DashboardDocument) => void,
) {
  const [id, setId] = useState<string | null>(null);
  const [name, setName] = useState("Untitled dashboard");
  const [baseline, setBaseline] = useState({ value, name });
  const [busy, setBusy] = useState("");
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Array<{ id: string; name: string }>>([]);
  const [selected, setSelected] = useState("");
  const dirty = value !== baseline.value || name !== baseline.name;
  const latest = useRef({ value, name, dirty });
  latest.current = { value, name, dirty };
  async function refresh() {
    setSaved(await store.list());
  }
  useEffect(() => {
    let active = true;
    store.list().then(
      (rows) => {
        if (active) setSaved(rows);
      },
      (e) => {
        if (active) setError(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function canReplace() {
    return (
      !lock.current &&
      (!latest.current.dirty ||
        window.confirm("Discard unsaved dashboard changes?"))
    );
  }
  function replace(document: DashboardDocument, title = "Untitled dashboard") {
    if (!canReplace()) return false;
    onChange(document);
    setId(null);
    setName(title);
    setBaseline({ value: document, name: title });
    setError("");
    return true;
  }
  async function save(asNew: boolean) {
    if (lock.current) return;
    lock.current = true;
    setBusy("Saving…");
    setError("");
    const snapshot = latest.current;
    const target = asNew || !id ? crypto.randomUUID() : id;
    try {
      await store.save(
        toDashboardRecords(snapshot.value, { id: target, name: snapshot.name }),
      );
      setId(target);
      setSelected(target);
      setBaseline({ value: snapshot.value, name: snapshot.name });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  async function open() {
    if (!selected || !canReplace()) return;
    lock.current = true;
    setBusy("Opening…");
    setError("");
    const before = latest.current;
    try {
      const records = await store.load(selected);
      if (!records) throw new Error("This dashboard no longer exists.");
      const document = fromDashboardRecords(records);
      // Recheck if editing continued while the load was in flight.
      if (
        (before.value !== latest.current.value ||
          before.name !== latest.current.name) &&
        !window.confirm("Discard changes made while opening this dashboard?")
      )
        return;
      onChange(document);
      setId(records.dashboard.id);
      setName(records.dashboard.name);
      setBaseline({ value: document, name: records.dashboard.name });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  const controls = (
    <section className="example-persistence" aria-label="Saved dashboards">
      <label>
        Dashboard name{" "}
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button disabled={!!busy} onClick={() => void save(false)}>
        Save
      </button>
      <button disabled={!!busy} onClick={() => void save(true)}>
        Save As
      </button>
      <label>
        Saved dashboards{" "}
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Choose a dashboard</option>
          {saved.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name || "Untitled dashboard"}
            </option>
          ))}
        </select>
      </label>
      <button disabled={!!busy || !selected} onClick={() => void open()}>
        Open saved dashboard
      </button>
      <button
        disabled={!!busy}
        onClick={() =>
          void refresh().then(
            () => setError(""),
            (e) => setError(e.message),
          )
        }
      >
        Refresh saved dashboards
      </button>
      <span role="status">
        {busy ||
          (error
            ? "Storage request failed"
            : dirty
              ? "Unsaved changes"
              : id
                ? "Saved"
                : "Not saved yet")}
      </span>
      {error && <p role="alert">{error}</p>}
    </section>
  );
  return { controls, replace, busy: !!busy };
}
