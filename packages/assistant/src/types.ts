import type {
  DashboardDocument,
  ExecutionOptions,
} from "@data-wysiwyg/document";
import type {
  TransformationOptions,
  WorkerFactory,
} from "@data-wysiwyg/worker";
import type { Connection } from "./connections.js";

export interface AssistantToolCall {
  id: string;
  name: string;
  arguments: string;
}
export interface AssistantMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCalls?: AssistantToolCall[];
  toolCallId?: string;
  /** Opaque provider continuation data; never displayed in chat. */
  providerMetadata?: Record<string, unknown>;
}
export interface AssistantTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}
/** Implement on the host (usually over authenticated HTTP), or use OpenRouter locally. */
export interface AssistantAdapter {
  complete(request: {
    messages: readonly AssistantMessage[];
    tools: readonly AssistantTool[];
    signal: AbortSignal;
    onText: (delta: string) => void;
  }): Promise<{
    content: string;
    toolCalls?: AssistantToolCall[];
    providerMetadata?: Record<string, unknown>;
  }>;
}
export interface AssistantHost {
  getDocument(): DashboardDocument;
  /** Monotonic, including user edits, undo and redo. */
  getRevision(): number;
  getConnections(): readonly Connection[];
  /** Synchronously check revision and commit through the editor's history. */
  commit(document: DashboardDocument, expectedRevision: number): void;
  workerFactory?: WorkerFactory;
  executionOptions?: ExecutionOptions;
  transformationOptions?: TransformationOptions;
}
export interface AssistantEvent {
  kind: "text" | "status" | "commit";
  text: string;
}
