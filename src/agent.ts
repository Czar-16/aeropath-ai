import { setTimeout as sleep } from "node:timers/promises";
import { AGENT_SYSTEM_PROMPT, AGENT_TOOLS, GOAL_SYSTEM_PROMPT, ToolInputError, applyGoalUpdate, isAgentTool, parseToolCall } from "./agent-tools.ts";
import type { AgentToolName, GoalUpdate, ObstacleCaseResolver } from "./agent-tools.ts";
import { AlternativeRouteGenerator } from "./alternative-routes.ts";
import type { AlternativeAttempt, AlternativeRouteOptions, AlternativeStrategy } from "./alternative-routes.ts";
import { MAX_GENERATION_ATTEMPTS, effectiveConstraintsSchema } from "./contracts.ts";
import type { EffectiveConstraints } from "./contracts.ts";
import { checkFeasibility } from "./feasibility.ts";
import type { FeasibilityResult } from "./feasibility.ts";
import { ProviderFailure } from "./llm-provider.ts";
import type { AssistantMessage, ModelMessage, ModelTool, ProviderDiagnostic, ToolCallingModel } from "./llm-provider.ts";
import { generateRoute } from "./pathfinder.ts";
import type { SearchValidation } from "./pathfinder.ts";
import { explainDecision } from "./recommendation.ts";
import { decideResultStatus } from "./result-status.ts";
import type { ResultStatusDecision, UnrecoveredFailure } from "./result-status.ts";
import type { CandidateComparison, RouteCandidate } from "./route-candidates.ts";
import type { RoutePolicy } from "./route-validator.ts";

const MAX_RETRIES = 3;
const MAX_CALLS_PER_TURN = 4;
const HISTORY_TURNS = 4;
const MAX_TOOL_TURN_CHARS = 24_000;

type ToolLabel = AgentToolName | "unknown";
export type AgentEvent =
  | { type: "tool_call"; tool: ToolLabel; turn: number; retry?: number }
  | { type: "tool_result"; tool: ToolLabel; outcome: string; attempts: number }
  | { type: "tool_execution"; tool: AgentToolName }
  | { type: "goal_requested"; changes: (keyof GoalUpdate)[]; max_altitude?: number; max_distance?: number;
      clearance?: number; preference?: GoalUpdate["preference"]; obstacle_count?: number; obstacle_id_count?: number;
      added_obstacle_count?: number }
  | { type: "feasibility"; outcome: FeasibilityResult["status"]; proofCode?: string }
  | { type: "generation_attempt"; attempt: number; strategyId: number; strategy: AlternativeStrategy }
  | ({ type: "search_validation"; attempt: number } & SearchValidation)
  | { type: "generation_result"; attempt: number; outcome: AlternativeAttempt["outcome"]; reason?: string }
  | { type: "validation"; attempt: number; strategy: number; outcome: AlternativeAttempt["outcome"];
      valid: boolean; failedChecks: string[]; candidateId?: number }
  | { type: "route_selection"; attempt: number; rankedIds: number[]; candidateId?: number;
      comparisons: ReturnType<typeof newCandidateDistances> }
  | { type: "ranking"; preference: EffectiveConstraints["preference"]; routes: ReturnType<typeof compactMetrics>[];
      recommendedRouteId: number }
  | { type: "model_correction"; turn: number; retry: number }
  | { type: "tool_retry"; tool: ToolLabel; retry: number; code: string }
  | { type: "provider_error"; turn: number; failure: ProviderDiagnostic }
  | { type: "model_retry"; turn: number; retry: number; issue: string; waitMs: number }
  | { type: "decision"; status: ResultStatusDecision["status"]; attempts: number; routeCount: number };

export interface AgentOptions {
  readonly maxModelTurns?: number;
  readonly maxProviderRetries?: number;
  readonly maxProviderRequests?: number;
  readonly modelTimeoutMs?: number;
  readonly maxRetryWaitMs?: number;
  readonly wait?: (ms: number) => Promise<void>;
  readonly search?: AlternativeRouteOptions["search"];
  readonly policy?: RoutePolicy;
  readonly resolveObstacleCase?: ObstacleCaseResolver;
  readonly obstacleCaseIds?: readonly string[];
  readonly validateGoal?: (constraints: EffectiveConstraints) => EffectiveConstraints;
  readonly onEvent?: (event: AgentEvent) => void;
}

export interface AgentInput {
  readonly request: string;
  readonly scenePath?: string;
  readonly constraints: unknown;
}

export type AgentResult = ResultStatusDecision & {
  readonly attempts: number;
  readonly effectiveConstraints: EffectiveConstraints | null;
  readonly explanation: string;
  readonly diagnostics: {
    readonly modelTurns: number;
    readonly providerRequests: number;
    readonly providerFailure?: ProviderDiagnostic;
    readonly attemptedStrategies: readonly number[];
    readonly generation: readonly AlternativeAttempt[];
    readonly feasibility: FeasibilityResult | null;
  };
};

type ToolFeedback = {
  ok: true;
  data: unknown;
} | {
  ok: false;
  code: string;
  message: string;
};

function reject(code: string, message: string): ToolFeedback {
  return { ok: false, code, message };
}

function compactMetrics(route: RouteCandidate) {
  return {
    id: route.id,
    length_m: Number(route.metrics.length_m.toFixed(3)),
    min_clearance_m: route.metrics.min_clearance_m === null ? null : Number(route.metrics.min_clearance_m.toFixed(3)),
  };
}

function newCandidateDistances(id: number, comparisons: readonly CandidateComparison[]) {
  return comparisons.filter(({ aId, bId }) => aId === id || bId === id).map(({ aId, bId, distinctness }) => {
    const other = aId === id ? bId : aId;
    if (distinctness.status === "witness") return { other, distinct: true, witness_m: distinctness.distanceM };
    if (distinctness.status === "measured") return { other, distinct: false, distance_m: distinctness.distanceM };
    return { other, distinct: null, reason: distinctness.status };
  });
}

function usableCalls(message: AssistantMessage | undefined): NonNullable<AssistantMessage["tool_calls"]> | null {
  const calls = message?.tool_calls;
  if (message?.role !== "assistant" || !Array.isArray(calls) || calls.length === 0 || calls.length > MAX_CALLS_PER_TURN ||
    calls.some((call) => typeof call?.id !== "string" || !call.id) ||
    new Set(calls.map(({ id }) => id)).size !== calls.length) return null;
  // Keep the original assistant message for tool-call association. Reject
  // oversized messages before adding them to context or invoking tools.
  try {
    return JSON.stringify(message).length <= MAX_TOOL_TURN_CHARS ? calls : null;
  } catch {
    return null;
  }
}

export function buildAgentTurn(
  request: string, current: EffectiveConstraints, generator?: AlternativeRouteGenerator,
  feasibility: FeasibilityResult | null = null, attempts = 0, needsCorrection = false,
  obstacleCaseIds?: readonly string[],
) {
  const selected = generator?.snapshot().routes.map(compactMetrics);
  const ready = selected?.length === 3 || feasibility?.status === "proven_infeasible" || attempts >= MAX_GENERATION_ATTEMPTS;
  const tools = AGENT_TOOLS.filter(({ function: { name } }) => {
    if (!generator) return name === "set_request_goal";
    if (ready) return name === "finish";
    // Finish can also check for a proof when feasibility has not been checked yet.
    if (name === "finish") return feasibility === null;
    return name !== "set_request_goal";
  });
  const state = {
    goalSet: Boolean(generator), start: current.start, goal: current.goal, bounds: current.bounds,
    limits: { max_altitude: current.max_altitude, max_distance: current.max_distance, clearance: current.clearance },
    preference: current.preference,
    obstacles: generator
      ? current.obstacles.slice(0, 12).map(({ id }) => id.slice(0, 80))
      : current.obstacles.slice(0, 100).map(({ id }) => id.slice(0, 100)),
    obstacleCount: current.obstacles.length,
    obstacleCaseIds: generator ? undefined : obstacleCaseIds,
    proof: feasibility?.status === "proven_infeasible" ? feasibility.code : feasibility?.status,
    selected, attemptsRemaining: generator ? MAX_GENERATION_ATTEMPTS - attempts : undefined,
    available: generator?.availableStrategies(),
  };
  const prompt = generator ? AGENT_SYSTEM_PROMPT : GOAL_SYSTEM_PROMPT;
  const correction = needsCorrection ? " Your last reply was unusable. Send one native function call." : "";
  const messages: ModelMessage[] = [
    { role: "system", content: `${prompt}${correction}\nCurrent state: ${JSON.stringify(state)}` },
    { role: "user", content: request },
  ];
  return { messages, tools };
}

async function timedCompletion(
  model: ToolCallingModel, messages: ModelMessage[], tools: ModelTool[], timeoutMs: number,
): Promise<AssistantMessage> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new ProviderFailure("timeout"));
      abort.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([model.complete(messages, tools, abort.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function runAgent(input: AgentInput, model: ToolCallingModel, options: AgentOptions = {}): Promise<AgentResult> {
  const maxTurns = options.maxModelTurns ?? 40;
  const providerRetries = options.maxProviderRetries ?? MAX_RETRIES;
  const providerLimit = options.maxProviderRequests ?? maxTurns * (providerRetries + 1);
  const timeoutMs = options.modelTimeoutMs ?? 45_000;
  const maxWait = options.maxRetryWaitMs ?? 20_000;
  if (!Number.isSafeInteger(maxTurns) || maxTurns < 1 ||
    !Number.isSafeInteger(providerRetries) || providerRetries < 0 || providerRetries > MAX_RETRIES ||
    !Number.isSafeInteger(providerLimit) || providerLimit < 1 ||
    !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647 ||
    !Number.isInteger(maxWait) || maxWait < 0 || maxWait > 2_147_483_647) {
    throw new RangeError("Agent limits must be valid positive turn and timeout values with a nonnegative retry wait.");
  }
  const wait = options.wait ?? sleep;
  const events = (event: AgentEvent) => {
    try {
      options.onEvent?.(event);
    } catch {
      // Observability must not interrupt planning or reveal logger errors.
    }
  };
  const parsed = effectiveConstraintsSchema.safeParse(input.constraints);
  let constraints: EffectiveConstraints | null = parsed.success ? parsed.data : null;
  let generator: AlternativeRouteGenerator | undefined;
  let feasibility: FeasibilityResult | null = null;
  let attempts = 0;
  let modelTurns = 0;
  let providerRequests = 0;
  let providerFailure: ProviderDiagnostic | undefined;
  const attemptedStrategies: number[] = [];
  const generation: AlternativeAttempt[] = [];
  const history: ModelMessage[][] = [];
  const failedTools = new Map<ToolLabel, number>();
  const executionFailures = new Set<ToolLabel>();

  const result = (decision: ResultStatusDecision): AgentResult => {
    if (decision.routes.length && constraints && decision.recommendedRouteId !== null) {
      events({ type: "ranking", preference: constraints.preference, routes: decision.routes.map(compactMetrics),
        recommendedRouteId: decision.recommendedRouteId });
    }
    events({ type: "decision", status: decision.status, attempts, routeCount: decision.routes.length });
    return {
      ...decision, attempts, effectiveConstraints: constraints, explanation: explainDecision(decision, constraints),
      diagnostics: { modelTurns, providerRequests, providerFailure, attemptedStrategies, generation, feasibility },
    };
  };
  const fail = (code: UnrecoveredFailure["code"], message: string): AgentResult =>
    result(decideResultStatus({ attempts, failure: { code, message } })!);
  if (!constraints || typeof input.request !== "string" || !input.request.trim() ||
    (!options.resolveObstacleCase && (typeof input.scenePath !== "string" || !input.scenePath.trim()))) {
    constraints = null;
    return fail("MALFORMED_INPUT", "Provide valid scene constraints, a scene path and a nonempty navigation request.");
  }

  let decision: ResultStatusDecision | null = null;
  const terminal = () => decideResultStatus({
    attempts, selection: generator?.snapshot() ?? { routes: [] }, feasibility: feasibility ?? { status: "unknown" },
  });
  const check = () => {
    if (!feasibility) {
      feasibility = checkFeasibility(constraints!, options.policy);
      events({ type: "feasibility", outcome: feasibility.status,
        proofCode: feasibility.status === "proven_infeasible" ? feasibility.code : undefined });
      if (feasibility.status === "proven_infeasible") decision = terminal();
    }
    return feasibility;
  };

  async function invoke(name: string, args: string, offered: readonly ModelTool[]): Promise<ToolFeedback> {
    try {
      const command = parseToolCall(name, args);
      if (command.name === "set_request_goal") {
        if (generator) return reject("GOAL_ALREADY_SET", "The goal was already applied for this request.");
        const args = command.args;
        events({ type: "tool_execution", tool: command.name });
        events({ type: "goal_requested", changes: Object.keys(args) as (keyof GoalUpdate)[],
          max_altitude: args.max_altitude, max_distance: args.max_distance, clearance: args.clearance,
          preference: args.preference, obstacle_count: args.obstacles?.length, obstacle_id_count: args.obstacle_ids?.length,
          added_obstacle_count: args.add_obstacles?.length });
        const update = await applyGoalUpdate(constraints!, input.scenePath, command.args, options.resolveObstacleCase);
        const updated = options.validateGoal?.(update) ?? update;
        generator = new AlternativeRouteGenerator(updated, {
          policy: options.policy,
          search: (scene, profile) => (options.search ?? generateRoute)(scene, {
            ...profile, onValidation: (event) => events({ type: "search_validation", attempt: attempts, ...event }),
          }),
        });
        constraints = updated;
        return { ok: true, data: { preference: updated.preference, obstacles: updated.obstacles.length } };
      }
      if (!generator) return reject("GOAL_REQUIRED", "Apply set_request_goal before using this tool.");

      if (!offered.some((tool) => tool.function.name === name)) {
        return reject("TOOL_UNAVAILABLE", "Choose a tool offered for this turn.");
      }
      events({ type: "tool_execution", tool: command.name });
      if (command.name === "check_feasibility") {
        const proof = check();
        return { ok: true, data: proof.status === "unknown" ? { status: proof.status } : { status: proof.status, code: proof.code } };
      }
      if (command.name === "finish") {
        check();
        decision ??= terminal();
        if (!decision) return reject("PREMATURE_FINISH", "More attempts remain. Use an available strategy to seek three distinct routes.");
        if (executionFailures.size > 0) {
          decision = decideResultStatus({
            attempts, failure: { code: "TOOL_FAILURE", message: "A required deterministic tool invocation remained unrecovered." },
          })!;
        }
        return { ok: true, data: { status: decision.status } };
      }
      if (attempts >= MAX_GENERATION_ATTEMPTS) return reject("ATTEMPT_LIMIT", "All 12 generation attempts are used. Call finish.");
      if (check().status === "proven_infeasible") {
        return { ok: true, data: { outcome: "proven_infeasible", attemptsRemaining: MAX_GENERATION_ATTEMPTS - attempts } };
      }
      const strategy = command.args.strategy;
      const selected = generator.availableStrategies().find(({ id }) => id === strategy);
      if (!selected) {
        return reject("STRATEGY_UNAVAILABLE", "Choose an unused strategy from the current state.");
      }
      attempts++;
      attemptedStrategies.push(strategy);
      events({ type: "generation_attempt", attempt: attempts, strategyId: strategy, strategy: selected.strategy });
      const attempt = generator.generateNext(strategy);
      if (!attempt) return reject("TOOL_EXECUTION_FAILED", "Generation failed. Choose another available strategy.");
      generation.push(attempt);
      const snapshot = generator.snapshot();
      const searchFailure = attempt.search && "reason" in attempt.search ? attempt.search : null;
      const issues = attempt.candidate?.validation.issues ?? searchFailure?.validationIssues ?? [];
      const newCandidate = attempt.candidate?.outcome === "retained" ? attempt.candidate.candidate : null;
      events({ type: "generation_result", attempt: attempts, outcome: attempt.outcome, reason: searchFailure?.reason });
      if (attempt.candidate || searchFailure?.validationIssues?.length) {
        events({ type: "validation", attempt: attempts, strategy, outcome: attempt.outcome,
          valid: attempt.candidate?.validation.status === "valid", failedChecks: issues.map(({ check }) => check),
          candidateId: newCandidate?.id });
      }
      const distances = newCandidate ? newCandidateDistances(newCandidate.id, snapshot.comparisons) : [];
      events({ type: "route_selection", attempt: attempts, rankedIds: snapshot.routes.map(({ id }) => id),
        candidateId: newCandidate?.id, comparisons: distances });
      if (!attempt.search && executionFailures.has(command.name)) {
        return reject("TOOL_EXECUTION_FAILED", "This strategy skipped the search. Choose another available strategy to recover generation.");
      }
      return {
        ok: true,
        data: {
          outcome: attempt.outcome,
          reason: searchFailure?.reason,
          failedChecks: issues.map(({ check }) => check),
          newRoute: newCandidate ? compactMetrics(newCandidate) : null,
          distances,
          distinctCount: snapshot.routes.length,
          attemptsRemaining: MAX_GENERATION_ATTEMPTS - attempts,
        },
      };
    } catch (error) {
      if (error instanceof ToolInputError) return reject(error.code, error.message);
      return reject("TOOL_EXECUTION_FAILED", "The deterministic tool failed. Retry with valid arguments or another available strategy.");
    }
  }

  let unusableTurns = 0;
  for (; modelTurns < maxTurns;) {
    modelTurns++;
    const { messages, tools } = buildAgentTurn(input.request, constraints!, generator, feasibility, attempts, unusableTurns > 0, options.obstacleCaseIds);
    messages.push(...history.flat());

    let assistant: AssistantMessage | undefined;
    for (let retry = 0; retry <= providerRetries; retry++) {
      if (providerRequests >= providerLimit) return fail("LLM_FAILURE", "The provider request budget was reached.");
      try {
        providerRequests++;
        assistant = await timedCompletion(model, messages, tools, timeoutMs);
        break;
      } catch (error) {
        providerFailure = (error instanceof ProviderFailure ? error : new ProviderFailure("request")).diagnostic;
        events({ type: "provider_error", turn: modelTurns, failure: providerFailure });
        if (!(error instanceof ProviderFailure) || !error.retryable || retry === providerRetries) {
          return fail("LLM_FAILURE", providerFailure.issue === "configuration"
            ? "The LLM provider configuration is missing or invalid."
            : "The model provider failed after its permitted request attempts.");
        }
        const delay = error.retryAfterMs ?? Math.min(maxWait, 250 * 2 ** retry);
        if (!Number.isFinite(delay) || delay < 0 || delay > maxWait) {
          return fail("LLM_FAILURE", "The provider requested a retry delay beyond the configured wait limit.");
        }
        events({ type: "model_retry", turn: modelTurns, retry: retry + 1, waitMs: delay, issue: error.issue });
        try {
          await wait(delay);
        } catch {
          return fail("LLM_FAILURE", "The wait before retrying the model provider failed.");
        }
      }
    }
    const calls = usableCalls(assistant);
    if (!assistant || !calls) {
      if (++unusableTurns > MAX_RETRIES) return fail("LLM_FAILURE", "The model did not return usable native tool calls.");
      if (modelTurns < maxTurns) events({ type: "model_correction", turn: modelTurns, retry: unusableTurns });
      continue;
    }
    unusableTurns = 0;
    const turn: ModelMessage[] = [assistant];
    let toolFailure: string | undefined;
    for (const call of calls) {
      const name = call.type === "function" ? call.function?.name : undefined;
      const label: ToolLabel = typeof name === "string" && isAgentTool(name) ? name : "unknown";
      events({ type: "tool_call", tool: label, turn: modelTurns, retry: decision || toolFailure ? undefined : failedTools.get(label) });
      const feedback = decision || toolFailure
        ? reject("TURN_CLOSED", "A terminal decision was already reached in this turn.")
        : typeof name === "string" && call.type === "function" && typeof call.function.arguments === "string"
          ? await invoke(name, call.function.arguments, tools)
          : reject("UNKNOWN_TOOL", "Use a native function tool with JSON arguments.");
      if (feedback.ok) {
        failedTools.delete(label);
        executionFailures.delete(label);
      } else if (!decision && !toolFailure) {
        if (feedback.code === "TOOL_EXECUTION_FAILED") executionFailures.add(label);
        const failures = (failedTools.get(label) ?? 0) + 1;
        failedTools.set(label, failures);
        if (failures > MAX_RETRIES) toolFailure = `The ${label} tool failed after three allowed retries.`;
        else if (label === "generate_routes" && attempts === MAX_GENERATION_ATTEMPTS && executionFailures.has(label)) {
          toolFailure = "Route generation failed and no planning attempts remain to retry it.";
        } else {
          events({ type: "tool_retry", tool: label, retry: failures, code: feedback.code });
        }
      }
      events({ type: "tool_result", tool: label, outcome: feedback.ok ? "ok" : feedback.code, attempts });
      turn.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(feedback) });
    }
    history.push(turn);
    if (history.length > HISTORY_TURNS) history.shift();
    if (toolFailure) return fail("TOOL_FAILURE", toolFailure);
    if (decision) return result(decision);
  }
  return fail("LLM_FAILURE", "The model turn limit was reached before an eligible finish call.");
}
