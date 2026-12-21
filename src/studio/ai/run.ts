import { runAgent } from "../../agent.ts";
import type { AgentEvent } from "../../agent.ts";
import { ToolInputError } from "../../agent-tools.ts";
import type { ToolCallingModel } from "../../llm-provider.ts";
import { WEB_POLICY, studioSceneSchema } from "../contracts.ts";
import type { StudioScene } from "../contracts.ts";
import { compilePlan, createTrace } from "../plan.ts";
import type { Plan, Trace, TraceEvent } from "../plan.ts";
import { presets } from "../presets.ts";

export interface AiRequestInput {
  scene: StudioScene;
  prompt: string;
}

export type AiReply = { plan: Plan } | { code: string; message: string; events: TraceEvent[] };

function recordAgentEvent(trace: Trace, event: AgentEvent) {
  switch (event.type) {
    case "tool_call":
      trace.record(event.type, { tool: event.tool, turn: event.turn, retry: event.retry ?? null });
      break;
    case "tool_result":
      trace.record(event.type, { tool: event.tool, outcome: event.outcome, attempts: event.attempts });
      break;
    case "feasibility":
      trace.record(event.type, { status: event.outcome, proof: event.proofCode ?? null });
      break;
    case "generation_attempt":
      trace.record("attempt_started", { attempt: event.attempt, strategy: event.strategy.kind, strategyId: event.strategyId });
      break;
    case "generation_result":
      trace.record("attempt_finished", { attempt: event.attempt, outcome: event.outcome, reason: event.reason ?? null });
      break;
    case "validation":
      trace.record(event.type, { attempt: event.attempt, valid: event.valid, checks: event.failedChecks.join(", ") });
      break;
    case "provider_error":
      trace.record(event.type, { turn: event.turn, issue: event.failure.issue, status: event.failure.httpStatus ?? null });
      break;
    case "model_retry":
      trace.record(event.type, { turn: event.turn, retry: event.retry, waitMs: event.waitMs });
      break;
    case "model_correction":
      trace.record(event.type, { turn: event.turn, retry: event.retry });
      break;
  }
}

export async function runStudioAgent(input: AiRequestInput, model: ToolCallingModel): Promise<AiReply> {
  const { scene, prompt } = input;
  const trace = createTrace();
  let attempt = 0;
  trace.record("ai_started");
  const result = await runAgent({ request: prompt, constraints: scene }, model, {
    maxModelTurns: 20,
    maxProviderRequests: 20,
    maxProviderRetries: 2,
    modelTimeoutMs: 4_000,
    maxRetryWaitMs: 2_000,
    policy: WEB_POLICY,
    obstacleCaseIds: presets.map(({ scene }) => scene.id),
    resolveObstacleCase(reference) {
      const match = presets.find(({ scene }) => scene.id === reference.toLowerCase());
      if (!match) throw new ToolInputError("CASE_UNAVAILABLE", "Choose one of the listed preset IDs.");
      return match.scene.obstacles;
    },
    validateGoal(updated) {
      const parsed = studioSceneSchema.safeParse({ ...updated, id: scene.id });
      if (!parsed.success) {
        throw new ToolInputError("INVALID_ARGUMENTS", "Use unique obstacle IDs, at most 100 boxes, and values within the studio limits.");
      }
      return parsed.data;
    },
    search: (constraints, options) => trace.search(attempt, { ...constraints, id: scene.id }, options),
    onEvent(event) {
      if (event.type === "generation_attempt") attempt = event.attempt;
      recordAgentEvent(trace, event);
    },
  });
  if (result.status === "error" || !result.effectiveConstraints) {
    const failure = result.status === "error" ? result.error : null;
    const lastToolResult = trace.events.findLast(({ type }) => type === "tool_result");
    const invalidChange = failure?.code === "TOOL_FAILURE" &&
      ["INVALID_ARGUMENTS", "CASE_UNAVAILABLE"].includes(String(lastToolResult?.detail.outcome));
    trace.record("ai_failed", { code: failure?.code ?? "OTHER" });
    return {
      code: invalidChange ? "AI_INVALID_CHANGE" : "AI_PROVIDER_FAILED",
      message: invalidChange
        ? "The assistant could not apply those changes. Try specifying exact limits or obstacle coordinates."
        : "The assistant couldn’t complete this run. Try again or generate routes in Manual mode.",
      events: trace.events,
    };
  }
  return { plan: compilePlan(
    { ...result.effectiveConstraints, id: scene.id }, result, result.attempts,
    result.diagnostics.feasibility ?? { status: "unknown" }, trace,
  ) };
}
