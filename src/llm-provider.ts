import OpenAI, { type APIError } from "openai";
import type {
  ChatCompletionAssistantMessageParam,
  ChatCompletionFunctionTool,
  ChatCompletionMessageParam,
} from "openai/resources/chat/completions";

export type AssistantMessage = ChatCompletionAssistantMessageParam;
export type ModelMessage = ChatCompletionMessageParam;
export type ModelTool = ChatCompletionFunctionTool;

export interface ToolCallingModel {
  complete(
    messages: readonly ModelMessage[],
    tools: readonly ModelTool[],
    signal: AbortSignal,
  ): Promise<AssistantMessage>;
}

type Environment = Readonly<Record<string, string | undefined>>;
type ProviderName = "openai-compatible" | "ollama";
export interface ProviderConfig {
  readonly provider: ProviderName;
  readonly baseUrl: string;
  readonly model: string;
}

type ProviderIssue = "configuration" | "rate_limit" | "timeout" | "connection" | "server" | "request" | "invalid_response";

export interface ProviderDiagnostic {
  readonly issue: ProviderIssue;
  readonly httpStatus?: number;
  readonly providerCode?: string;
  readonly providerType?: string;
  readonly parameter?: string;
  readonly detail: string;
}

const issueDetails: Record<ProviderIssue, string> = {
  configuration: "The LLM provider configuration is missing or invalid.",
  rate_limit: "The provider rate-limited the chat completion.",
  timeout: "The chat completion timed out.",
  connection: "The provider could not be reached.",
  server: "The provider could not process the chat completion.",
  request: "The chat completion request failed.",
  invalid_response: "The provider did not produce a usable chat completion.",
};

export class ProviderFailure extends Error {
  readonly issue: ProviderIssue;
  readonly retryAfterMs?: number;
  readonly diagnostic: ProviderDiagnostic;

  constructor(issue: ProviderIssue, retryAfterMs?: number, metadata?: Omit<ProviderDiagnostic, "issue">) {
    super(`Model provider failure (${issue}).`);
    this.issue = issue;
    this.retryAfterMs = retryAfterMs;
    this.diagnostic = { detail: issueDetails[issue], ...metadata, issue };
  }

  get retryable(): boolean {
    return this.issue !== "request" && this.issue !== "configuration";
  }
}

export function readProviderConfig(env: Environment): ProviderConfig {
  const provider = env.LLM_PROVIDER?.trim();
  if (provider !== "openai-compatible" && provider !== "ollama") {
    throw new Error("LLM_PROVIDER must be openai-compatible or ollama.");
  }
  const ollama = provider === "ollama";
  const model = env.LLM_MODEL?.trim() || (ollama ? "qwen3:8b" : "");
  if (!model || !/^[\w./:-]+$/.test(model)) throw new Error("LLM_MODEL must be a valid model identifier.");

  const value = env.LLM_BASE_URL?.trim() || (ollama ? "http://localhost:11434/v1" : "");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("LLM_BASE_URL must be an absolute HTTP or HTTPS URL.");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("LLM_BASE_URL must use HTTP or HTTPS without credentials, query parameters or fragments.");
  }
  if (!ollama) {
    const key = env.LLM_API_KEY?.trim();
    if (!key || /[\s\u0000-\u001f\u007f]/.test(key)) {
      throw new Error("LLM_API_KEY must be supplied as a single token for the OpenAI-compatible provider.");
    }
  }
  return { provider, model, baseUrl: url.href.replace(/\/+$/, "") };
}

function parseRetryAfter(headers: Headers | undefined): number | undefined {
  const ms = headers?.get("retry-after-ms");
  if (ms && /^\d+(?:\.\d+)?$/.test(ms)) return Number(ms);
  const value = headers?.get("retry-after")?.trim();
  if (!value) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value) * 1_000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

// Provider text and error bodies can echo prompts, generated arguments, and
// credentials. Only expose recognized metadata and locally written details.
const knownErrorIdentifiers = new Set([
  "authentication_error", "context_length_exceeded", "insufficient_quota", "invalid_api_key",
  "invalid_function_parameters", "invalid_json_schema", "invalid_request_error", "invalid_schema",
  "invalid_type", "invalid_value", "missing_required_parameter", "model_decommissioned",
  "model_not_found", "permission_denied", "rate_limit_error", "rate_limit_exceeded",
  "server_error", "service_unavailable", "tool_use_failed", "unsupported_parameter", "unsupported_value",
]);

function safeErrorIdentifier(value: string | null | undefined): string | undefined {
  return value && knownErrorIdentifiers.has(value) ? value : undefined;
}

function describeApiError(error: APIError, issue: ProviderIssue): Omit<ProviderDiagnostic, "issue"> {
  const path = /\b(?:tools\[\d{1,3}\]\.function\.parameters|messages\[\d{1,3}\](?:\.(?:content|name|tool_calls|tool_call_id))?)\b/;
  const plainParam = /^(?:model|messages|tools|tool_choice|parallel_tool_calls|reasoning_effort|temperature|max_tokens|max_completion_tokens)$/;
  const rawParam = typeof error.param === "string" ? error.param : undefined;
  const parameter = rawParam && plainParam.test(rawParam) ? rawParam
    : rawParam?.match(path)?.[0] ?? error.message.match(path)?.[0];
  let detail = issueDetails[issue];
  if (error.code === "tool_use_failed") {
    detail = "The provider failed to generate a valid native tool call.";
  } else if (/invalid (?:json )?schema|schema validation/i.test(error.message) ||
    ["invalid_schema", "invalid_json_schema", "invalid_function_parameters"].includes(error.code ?? "")) {
    detail = /\bitems\b/i.test(error.message)
      ? "The provider rejected an array items definition in a tool schema."
      : "The provider rejected a tool parameter schema.";
  } else if (error.error && Object.hasOwn(error.error, "failed_generation")) {
    detail = "The provider failed to generate a valid native tool call.";
  } else if (error.status === 401 || error.status === 403) {
    detail = "The provider denied authentication or access.";
  } else if (error.status === 400 && /not supported|unsupported/i.test(error.message)) {
    detail = "The provider reported an unsupported request option.";
  }
  return {
    httpStatus: error.status, providerCode: safeErrorIdentifier(error.code),
    providerType: safeErrorIdentifier(error.type), parameter, detail,
  };
}

function safeProviderFailure(error: unknown, signal: AbortSignal): ProviderFailure {
  if (error instanceof ProviderFailure) return error;
  if (signal.aborted || error instanceof OpenAI.APIConnectionTimeoutError) return new ProviderFailure("timeout");
  if (error instanceof OpenAI.APIConnectionError) return new ProviderFailure("connection");
  if (error instanceof OpenAI.APIError) {
    let issue: ProviderIssue = "request";
    if (error.status === 429) issue = "rate_limit";
    else if (error.status === 408) issue = "timeout";
    else if (error.code === "tool_use_failed") issue = "invalid_response";
    else if (error.status === 409 || (error.status !== undefined && error.status >= 500)) issue = "server";
    return new ProviderFailure(issue, parseRetryAfter(error.headers), describeApiError(error, issue));
  }
  return new ProviderFailure("request");
}

/** Takes configuration at runtime. Request credentials stay inside the SDK client. */
export function createProviderFromEnv(
  env: Environment, fetch?: typeof globalThis.fetch,
): ToolCallingModel & Pick<ProviderConfig, "provider" | "model"> {
  const config = readProviderConfig(env);
  const client = new OpenAI({
    baseURL: config.baseUrl,
    apiKey: config.provider === "ollama" ? "ollama" : env.LLM_API_KEY?.trim(),
    maxRetries: 0,
    logLevel: "off",
    fetch,
  });
  return {
    provider: config.provider, model: config.model,
    async complete(messages, tools, signal) {
      try {
        const response = await client.chat.completions.create({
          model: config.model,
          messages: [...messages],
          tools: [...tools],
        }, { signal });
        const message = response.choices?.[0]?.message;
        if (!message || message.role !== "assistant") throw new ProviderFailure("invalid_response");
        return { role: "assistant", content: message.content ?? null, tool_calls: message.tool_calls };
      } catch (error) {
        // Raw HTTP errors can include the authorization value or response body.
        throw safeProviderFailure(error, signal);
      }
    },
  };
}
