// Opt-in developer probe. Importing this module never sends a request.
import { readFile } from "node:fs/promises";
import { Ajv } from "ajv";
import { isAgentTool } from "../src/agent-tools.ts";
import { buildAgentTurn } from "../src/agent.ts";
import { sceneSchema } from "../src/contracts.ts";
import { createProviderFromEnv, ProviderFailure, readProviderConfig } from "../src/llm-provider.ts";
import type { ModelTool } from "../src/llm-provider.ts";

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
}

// Only local labels, known tool names and schema locations can leave this module.
// In particular, an unknown name, additional property or enum value can contain a secret.
function inspectCall(name: unknown, args: unknown, tools: readonly ModelTool[]) {
  const tool = tools.find((item) => item.function.name === name);
  if (typeof name === "string" && !tool) {
    return { finding: "unadvertised_name", tool: isAgentTool(name) ? name : undefined };
  }
  if (typeof args === "string") {
    try {
      args = JSON.parse(args);
    } catch {
      return { finding: "malformed_arguments", tool: tool?.function.name };
    }
  }
  if (!tool || args === undefined) return { finding: "unrecognized_format", tool: tool?.function.name };
  const ajv = new Ajv({ logger: false });
  if (!ajv.validate(tool.function.parameters!, args)) {
    const error = ajv.errors![0];
    return { finding: "schema_violation", tool: tool.function.name, rule: error.keyword, schemaPath: error.schemaPath };
  }
  return { finding: "matches_advertised_schema", tool: tool.function.name };
}

function inspectGeneration(value: unknown, tools: readonly ModelTool[]) {
  if (value == null) return { finding: "failed_generation_absent" };
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      const match = /^\s*<function=([^>\s]+)>\s*([\s\S]*?)\s*<\/function>\s*$/.exec(String(value));
      return match ? inspectCall(match[1], match[2], tools) : { finding: "unrecognized_format" };
    }
  }
  const outer = record(value);
  const calls = outer.tool_calls ?? value;
  if (Array.isArray(calls)) return { calls: calls.slice(0, 4).map((call) => inspectCallObject(call, tools)), count: calls.length };
  if (Object.hasOwn(outer, "attempted_arguments")) {
    if (outer.name === undefined && tools.length === 1) {
      const assumedTool = tools[0].function.name;
      return { nameReported: false, assumedTool, ...inspectCall(assumedTool, outer.attempted_arguments, tools) };
    }
    return inspectCall(outer.name, outer.attempted_arguments, tools);
  }
  return inspectCallObject(outer, tools);
}

function inspectCallObject(value: unknown, tools: readonly ModelTool[]) {
  const call = record(value);
  const fn = record(call.function ?? call);
  return inspectCall(fn.name, Object.hasOwn(fn, "arguments") ? fn.arguments : fn.parameters, tools);
}

export async function verifyInitialGroqTurn(
  env: Record<string, string | undefined> = process.env, transport: typeof fetch = globalThis.fetch,
) {
  const config = readProviderConfig(env);
  if (config.provider !== "openai-compatible" || config.baseUrl !== "https://api.groq.com/openai/v1" ||
    config.model !== "openai/gpt-oss-120b") {
    throw new Error("Set LLM_PROVIDER, LLM_BASE_URL and LLM_MODEL for the Groq GPT-OSS 120B endpoint.");
  }
  const scene = sceneSchema.parse(JSON.parse(await readFile(new URL("../fixtures/scenes/scene_a.json", import.meta.url), "utf8")));
  const { messages, tools } = buildAgentTurn("Find three routes and recommend the shortest.", scene);
  let generation: ReturnType<typeof inspectGeneration> | undefined;
  let providerHint: string | undefined;
  const model = createProviderFromEnv(env, async (url, init) => {
    const response = await transport(url, { ...init, redirect: "error" });
    if (response.status === 400) {
      const body = await response.clone().json().catch(() => null);
      const error = record(record(body).error);
      if (error.code === "tool_use_failed") {
        generation = inspectGeneration(error.failed_generation, tools);
        const reason = record(error.failed_generation).reason;
        const hints = [reason, error.message].filter((text): text is string => typeof text === "string").join(" ");
        if (/not in request\.tools|unknown tool|tool not found/i.test(hints)) providerHint = "unadvertised_name";
        else if (/not valid JSON|invalid JSON|malformed JSON/i.test(hints)) providerHint = "malformed_json";
        else if (/did not match schema|schema validation/i.test(hints)) providerHint = "schema_violation";
      }
    }
    return response;
  });
  try {
    const reply = await model.complete(messages, tools, AbortSignal.timeout(45_000));
    return { outcome: "completion", count: reply.tool_calls?.length ?? 0,
      calls: reply.tool_calls?.map((call) => inspectCallObject(call, tools)) ?? [] };
  } catch (error) {
    return { outcome: "provider_error", failure: error instanceof ProviderFailure ? error.diagnostic : undefined, providerHint, generation };
  }
}
