import { useState } from "react";
import {
  createOpenRouterAdapter,
  type AssistantAdapter,
} from "@data-wysiwyg/react";

export function AssistantSettings({
  onChange,
}: {
  onChange: (adapter: AssistantAdapter | undefined) => void;
}) {
  const [key, setKey] = useState("");
  const model = "z-ai/glm-5.3-flash";
  const [enabled, setEnabled] = useState(false);
  function disconnect() {
    onChange(undefined);
    setEnabled(false);
    setKey("");
  }
  return (
    <details className="assistant-settings">
      <summary>
        AI assistant ·{" "}
        {enabled ? "Connected to OpenRouter" : "Connect OpenRouter"}
      </summary>
      <p>
        Use your OpenRouter key to build dashboards in chat. Requests go
        directly from this browser to OpenRouter. Connected data may be sent to
        GLM-5.3 Flash via DeepInfra FP4. Provider fallbacks are disabled. Your
        key stays in memory until you disconnect or reload.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim() && model) {
            onChange(
              createOpenRouterAdapter({
                apiKey: key,
                model,
                provider: { only: ["deepinfra/fp4"], allow_fallbacks: false },
              }),
            );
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
          <input value={model} readOnly />
        </label>
        <button disabled={!key.trim() || !model} type="submit">
          {enabled ? "Reconnect assistant" : "Connect assistant"}
        </button>
        {enabled && (
          <button type="button" onClick={disconnect}>
            Disconnect assistant
          </button>
        )}
      </form>
    </details>
  );
}
