import type { AlternativeStrategy } from "../../src/alternative-routes.ts";
import type { AssistantMessage, ModelMessage, ProviderFailure, ToolCallingModel } from "../../src/llm-provider.ts";

export function call(name: string, args: unknown, id = name): NonNullable<AssistantMessage["tool_calls"]>[number] {
  return { type: "function", id, function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } };
}

export function reply(name: string, args: unknown = {}): AssistantMessage {
  return { role: "assistant", content: null, tool_calls: [call(name, args)] };
}

export function stub(respond: (messages: readonly ModelMessage[]) => AssistantMessage | Promise<AssistantMessage>): ToolCallingModel {
  return { complete: async (messages) => respond(messages) };
}

export function offlineScript(...turns: (AssistantMessage | ProviderFailure | Error)[]): ToolCallingModel {
  return stub(() => {
    const next = turns.shift();
    if (next instanceof Error) throw next;
    if (!next) throw new Error("Offline model received an unexpected turn.");
    return next;
  });
}

export interface PromptState {
  goalSet: boolean;
  attemptsRemaining: number;
  proof?: string;
  selected?: { id: number; min_clearance_m: number | null }[];
  available?: { id: number; strategy: AlternativeStrategy }[];
}

export function state(messages: readonly ModelMessage[]): PromptState {
  const system = messages[0];
  if (system.role !== "system" || typeof system.content !== "string") throw new Error("Expected the agent system prompt.");
  return JSON.parse(system.content.split("\nCurrent state: ")[1]) as PromptState;
}

function lastTool(messages: readonly ModelMessage[]) {
  const last = messages.at(-1);
  return last?.role === "tool" && typeof last.content === "string" ? JSON.parse(last.content) : null;
}

export function adaptiveModel(
  goal: object = {},
  choose?: (available: NonNullable<PromptState["available"]>, current: PromptState) => number | undefined,
  inspectFeedback?: (feedback: ReturnType<typeof lastTool>) => void,
): ToolCallingModel {
  return stub((messages) => {
    const current = state(messages);
    const feedback = lastTool(messages);
    inspectFeedback?.(feedback);
    if (!current.goalSet) return reply("set_request_goal", goal);
    if (!current.proof) return reply("check_feasibility");
    if (current.proof !== "unknown" || current.selected?.length === 3 || current.attemptsRemaining === 0) return reply("finish");
    const available = current.available ?? [];
    return reply("generate_routes", { strategy: choose?.(available, current) ?? available[0].id });
  });
}
