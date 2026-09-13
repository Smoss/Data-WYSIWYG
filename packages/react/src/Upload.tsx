import {
  isImportFormat,
  type DataType,
  type ImportFormat,
  type TableData,
} from "@data-wysiwyg/data";
import { createSource } from "@data-wysiwyg/document";
import { EngineClient, type WorkerFactory } from "@data-wysiwyg/worker";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ControlledProps } from "./state.js";
import { UploadPreview } from "./UploadPreview.js";
export interface UploadProps extends ControlledProps {
  workerFactory?: WorkerFactory;
  renderTrigger?: (open: () => void) => ReactNode;
}
export function FileUpload({
  value,
  onChange,
  workerFactory,
  renderTrigger,
}: UploadProps) {
  const client = useMemo(
    () => new EngineClient(workerFactory),
    [workerFactory],
  );
  const input = useRef<HTMLInputElement>(null);
  const serial = useRef(0);
  const previousValue = useRef(value);
  useEffect(() => {
    if (previousValue.current !== value) {
      previousValue.current = value;
      close();
    }
  }, [value]);
  const [file, setFile] = useState<{
    name: string;
    text: string;
    format: ImportFormat;
  }>();
  const [preview, setPreview] = useState<TableData>();
  const [overrides, setOverrides] = useState<Record<string, DataType>>({});
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(
    () => () => {
      serial.current++;
      client.dispose();
    },
    [client],
  );
  async function parse(
    f: NonNullable<typeof file>,
    o: Record<string, DataType>,
  ) {
    const rev = ++serial.current;
    setPending(true);
    setError("");
    try {
      const data = await client.import(f.text, f.format, o);
      if (rev === serial.current) setPreview(data);
    } catch (e) {
      if (rev === serial.current && (e as Error).name !== "AbortError") {
        setError((e as Error).message);
      }
    } finally {
      if (rev === serial.current) setPending(false);
    }
  }
  function close() {
    serial.current++;
    client.cancel();
    setPending(false);
    setFile(undefined);
    setPreview(undefined);
    setError("");
  }
  async function selectFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const ext = f.name.split(".").pop()?.toLowerCase();
    if (!isImportFormat(ext)) {
      setError("Choose a CSV or JSON file");
      return;
    }
    const rev = ++serial.current;
    client.cancel();
    try {
      const text = await f.text();
      if (rev !== serial.current) return;
      const newFile = {
        name: f.name,
        text,
        format: ext,
      };
      setOverrides({});
      setPreview(undefined);
      setFile(newFile);
      void parse(newFile, {});
    } catch (error) {
      if (rev === serial.current) setError((error as Error).message);
    }
  }
  function handleDialogKey(e: React.KeyboardEvent<HTMLElement>) {
    if (e.key === "Escape") close();
    if (e.key === "Tab") {
      const controls = e.currentTarget.querySelectorAll<HTMLElement>(
        "button:not(:disabled),select,input",
      );
      const first = controls[0],
        last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
  }
  function overrideColumn(column: string, type: DataType): void {
    if (!file) return;
    const next = { ...overrides, [column]: type };
    setOverrides(next);
    void parse(file, next);
  }
  function addDataset(): void {
    if (!preview || !file) return;
    onChange({
      ...value,
      datasets: [
        ...value.datasets,
        createSource(file.name.replace(/\.[^.]+$/, ""), preview),
      ],
    });
    close();
  }
  return (
    <div className="dw-upload">
      <input
        ref={input}
        type="file"
        accept=".csv,.json,text/csv,application/json"
        aria-label="Upload dataset"
        hidden
        onChange={selectFile}
      />
      {renderTrigger ? (
        renderTrigger(() => input.current?.click())
      ) : (
        <button
          type="button"
          className="dw-primary"
          onClick={() => input.current?.click()}
        >
          Upload dataset
        </button>
      )}
      {!file && error && <p role="alert">{error}</p>}
      {file && (
        <div className="dw-modal-backdrop">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Import dataset"
            className="dw-modal"
            onKeyDown={handleDialogKey}
          >
            <header>
              <h2>Import {file.name}</h2>
              <button type="button" autoFocus onClick={close}>
                Cancel
              </button>
            </header>
            <p>
              Review column types before adding this dataset. Your file stays in
              this browser.
            </p>
            {pending && <p role="status">Reading dataset…</p>}
            {error && <p role="alert">{error}</p>}
            {preview && (
              <UploadPreview
                preview={preview}
                overrides={overrides}
                onOverride={overrideColumn}
              />
            )}
            <footer>
              <button
                type="button"
                className="dw-primary"
                disabled={!preview || pending || !!error}
                onClick={addDataset}
              >
                Add dataset
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
