import { useEffect, useId, useRef, useState } from "react";
import {
  DashboardAssistant,
  type AssistantAdapter,
  type AssistantHost,
} from "@data-wysiwyg/assistant";

export function AssistantPanel({
  adapter,
  host,
}: {
  adapter: AssistantAdapter;
  host: AssistantHost;
}) {
  const promptId = useId();
  const [open, setOpen] = useState(true);
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<
    Array<{ role: string; text: string }>
  >([]);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState("");
  const runtime = useRef<DashboardAssistant | null>(null);
  const generation = useRef(0);
  const busy = useRef(false);
  const latest = useRef(host);
  latest.current = host;
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const assistant = new DashboardAssistant({
      ...host,
      getDocument: () => latest.current.getDocument(),
      getRevision: () => latest.current.getRevision(),
      getConnections: () => latest.current.getConnections(),
      commit: (doc, revision) => latest.current.commit(doc, revision),
    });
    runtime.current = assistant;
    busy.current = false;
    setPending(false);
    setMessages([]);
    setStatus("");
    setError("");
    setRetry("");
    return () => {
      generation.current++;
      assistant.dispose();
      runtime.current = null;
    };
    // An adapter/options change cancels work and starts a fresh protocol session.
  }, [
    adapter,
    host.workerFactory,
    host.executionOptions?.maxRows,
    host.transformationOptions?.timeoutMs,
    host.transformationOptions?.memoryLimitBytes,
  ]);
  useEffect(() => {
    log.current?.scrollTo?.({ top: log.current.scrollHeight });
  }, [messages, status]);
  async function send(text: string) {
    const assistant = runtime.current;
    if (!text.trim() || busy.current || !assistant) return;
    busy.current = true;
    const run = generation.current;
    setPending(true);
    setError("");
    setPrompt("");
    setRetry(text);
    setMessages((previous) => [
      ...previous,
      { role: "You", text },
      { role: "Assistant", text: "" },
    ]);
    try {
      await assistant.send(text, adapter, (event) => {
        if (run !== generation.current) return;
        if (event.kind === "text")
          setMessages((previous) =>
            previous.map((m, index) =>
              index === previous.length - 1
                ? { ...m, text: m.text + event.text }
                : m,
            ),
          );
        else setStatus(event.text);
      });
      if (run === generation.current) {
        setStatus("Finished. Changes remain editable and undoable.");
        setRetry("");
      }
    } catch (e) {
      if (run === generation.current) {
        setError((e as Error).message);
        setStatus("");
      }
    } finally {
      if (run === generation.current) {
        busy.current = false;
        setPending(false);
      }
    }
  }
  return (
    <aside
      className={`dw-assistant ${open ? "is-open" : ""}`}
      aria-label="Dashboard assistant"
    >
      <button
        type="button"
        className="dw-assistant-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide assistant" : "Ask AI"}
      </button>
      <div hidden={!open}>
        <h3>Build with AI</h3>
        <p className="dw-muted">
          Describe your dashboard. The assistant can query connected data and
          edit charts. Use Undo to revert a change.
        </p>
        <div
          className="dw-assistant-log"
          role="log"
          aria-label="Assistant conversation"
          ref={log}
        >
          {messages.map((message, index) => (
            <div
              className={`dw-assistant-message ${message.role === "You" ? "is-user" : ""}`}
              key={index}
            >
              <strong>{message.role}</strong>
              <p>
                {message.text ||
                  (pending && index === messages.length - 1
                    ? "Working…"
                    : "See status below.")}
              </p>
            </div>
          ))}
        </div>
        <p role="status">{status}</p>
        {error && <p role="alert">{error}</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(prompt);
          }}
        >
          <label htmlFor={promptId}>Message</label>
          <textarea
            id={promptId}
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Build a sales dashboard by store…"
          />
          <div className="dw-query-actions">
            <button type="submit" disabled={pending || !prompt.trim()}>
              Send
            </button>
            {pending && (
              <button type="button" onClick={() => runtime.current?.stop()}>
                Stop
              </button>
            )}
            {!pending && error && retry && (
              <button
                type="button"
                onClick={() =>
                  void send(
                    `Continue my previous request, inspecting the current dashboard first to avoid repeating completed work: ${retry}`,
                  )
                }
              >
                Retry
              </button>
            )}
          </div>
        </form>
      </div>
    </aside>
  );
}
