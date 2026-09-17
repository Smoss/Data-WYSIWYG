import { useEffect, useState } from "react";
import {
  createOpenRouterAdapter,
  listOpenRouterModels,
  type AssistantAdapter,
} from "@data-wysiwyg/react";

export function AssistantSettings({
  onChange,
}: {
  onChange: (adapter: AssistantAdapter | undefined) => void;
}) {
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<Array<{ id: string; name: string }>>([]);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState("");
  const [load, setLoad] = useState(0);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const controller = new AbortController();
    setError("");
    listOpenRouterModels(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        setModels(items);
        setModel((previous) => previous || items[0]?.id || "");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(
            "Could not load OpenRouter models. Check your connection and retry.",
          );
      });
    return () => controller.abort();
  }, [expanded, load]);
  function disconnect() {
    onChange(undefined);
    setEnabled(false);
    setKey("");
  }
  return (
    <details
      className="assistant-settings"
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary>
        AI assistant ·{" "}
        {enabled ? "Connected to OpenRouter" : "Connect OpenRouter"}
      </summary>
      <p>
        Use your OpenRouter key to build dashboards in chat. Requests go
        directly from this browser to OpenRouter. Connected data may be sent to
        your selected model. Your key stays in memory until you disconnect or
        reload.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim() && model) {
            onChange(createOpenRouterAdapter({ apiKey: key, model }));
            setEnabled(true);
            setKey("");
          }
        }}
      >
        <label>
          OpenRouter API key
          <input
            type="password"
            autoComplete="off"
            value={key}
            placeholder={
              enabled
                ? "Connected · enter a key to reconnect"
                : "Paste key here"
            }
            onChange={(e) => setKey(e.target.value)}
          />
        </label>
        <label>
          AI model
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {!models.length && (
              <option value="">Loading tool-capable models…</option>
            )}
            {models.map((m) => (
              <option value={m.id} key={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <button disabled={!key.trim() || !model} type="submit">
          {enabled ? "Reconnect assistant" : "Connect assistant"}
        </button>
        {enabled && (
          <button type="button" onClick={disconnect}>
            Disconnect assistant
          </button>
        )}
        {error && (
          <>
            <p role="alert">{error}</p>
            <button type="button" onClick={() => setLoad(load + 1)}>
              Reload models
            </button>
          </>
        )}
      </form>
    </details>
  );
}
