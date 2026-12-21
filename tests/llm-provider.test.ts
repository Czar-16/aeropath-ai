import { readFileSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";
import { verifyInitialGroqTurn } from "../scripts/verify-groq-turn.ts";
import { runAgent } from "../src/agent.ts";
import { AGENT_TOOLS, parseToolCall } from "../src/agent-tools.ts";
import { createProviderFromEnv, readProviderConfig } from "../src/llm-provider.ts";
import type { ModelMessage } from "../src/llm-provider.ts";

const fakeKey = "offline-test-token";
const groq = {
  LLM_PROVIDER: "openai-compatible",
  LLM_MODEL: "openai/gpt-oss-120b",
  LLM_BASE_URL: "https://api.groq.com/openai/v1",
  LLM_API_KEY: fakeKey,
};
const signal = new AbortController().signal;
const nativeCall = { id: "tool-123", type: "function", function: { name: "finish", arguments: "{}" } } as const;

function sceneInput(id: "a" | "c") {
  const scenePath = new URL(`../fixtures/scenes/scene_${id}.json`, import.meta.url);
  return {
    scenePath: scenePath.pathname,
    request: "Find three routes and recommend the shortest.",
    constraints: JSON.parse(readFileSync(scenePath, "utf8")),
  };
}

describe("provider configuration and SDK transport", () => {
  test("loads OpenAI-compatible metadata without exposing the key", () => {
    expect(readProviderConfig(groq)).toEqual({
      provider: "openai-compatible", model: "openai/gpt-oss-120b", baseUrl: "https://api.groq.com/openai/v1",
    });
    expect(JSON.stringify(readProviderConfig(groq))).not.toContain(fakeKey);
  });

  test("supports configurable Ollama and defaults without a key", () => {
    expect(readProviderConfig({ LLM_PROVIDER: "ollama" })).toEqual({
      provider: "ollama", model: "qwen3:8b", baseUrl: "http://localhost:11434/v1",
    });
    expect(readProviderConfig({ LLM_PROVIDER: "ollama", LLM_MODEL: "custom:8b", LLM_BASE_URL: "http://localhost:9988/v1/" }))
      .toMatchObject({ model: "custom:8b", baseUrl: "http://localhost:9988/v1" });
  });

  test.each([
    [{}, "LLM_PROVIDER"],
    [{ ...groq, LLM_PROVIDER: "unknown" }, "LLM_PROVIDER"],
    [{ ...groq, LLM_MODEL: "" }, "LLM_MODEL"],
    [{ ...groq, LLM_API_KEY: "" }, "LLM_API_KEY"],
    [{ ...groq, LLM_API_KEY: "bad\nkey" }, "LLM_API_KEY"],
    [{ ...groq, LLM_BASE_URL: "invalid" }, "LLM_BASE_URL"],
    [{ ...groq, LLM_BASE_URL: `https://user:${fakeKey}@example.com/v1` }, "LLM_BASE_URL"],
    [{ ...groq, LLM_BASE_URL: "ftp://example.com" }, "LLM_BASE_URL"],
  ])("rejects malformed configuration by variable name, with clean error text", (env, variable) => {
    expect(() => readProviderConfig(env)).toThrow(variable);
    try {
      readProviderConfig(env);
    } catch (error) {
      expect(String(error)).not.toContain(fakeKey);
    }
  });

  test("uses the SDK's native Chat Completions messages with no parallel-tool flag", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      choices: [{ message: { role: "assistant", content: null, tool_calls: [nativeCall] } }],
    }));
    const model = createProviderFromEnv(groq, transport);
    const messages: ModelMessage[] = [
      { role: "user", content: "Find routes" },
      { role: "assistant", content: "Checking.", tool_calls: [nativeCall] },
      { role: "tool", tool_call_id: nativeCall.id, content: '{"ok":false}' },
    ];
    expect(await model.complete(messages, AGENT_TOOLS, signal)).toEqual({
      role: "assistant", content: null, tool_calls: [nativeCall],
    });
    const [url, request] = transport.mock.calls[0];
    expect(String(url)).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(JSON.parse(String(request?.body))).toEqual({ model: groq.LLM_MODEL, messages, tools: AGENT_TOOLS });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  test("advertises homogeneous coordinate arrays while retaining exact length and obstacle validation", () => {
    const corner = { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 };
    const goalParameters = AGENT_TOOLS.find(({ function: tool }) => tool.name === "set_request_goal")?.function.parameters;
    expect(goalParameters).toMatchObject({
      type: "object",
      additionalProperties: false,
      properties: {
        obstacles: {
          items: {
            additionalProperties: false, properties: { min: corner, max: corner },
          },
        },
        add_obstacles: {
          type: "array", minItems: 1, maxItems: 100,
          items: {
            additionalProperties: false, required: ["id", "min", "max"],
            properties: { id: { type: "string", minLength: 1, maxLength: 100 }, min: corner, max: corner },
          },
        },
      },
    });
    const wireSchema = JSON.stringify(goalParameters);
    expect(wireSchema).not.toContain('"additionalItems"');
    expect(wireSchema).not.toContain('"readOnly"');

    const call = (min: number[]) => parseToolCall("set_request_goal", JSON.stringify({
      obstacles: [{ id: "box", min, max: [3, 4, 5] }],
    }));
    expect(call([0, 1, 2])).toMatchObject({ name: "set_request_goal", args: { obstacles: [{ min: [0, 1, 2] }] } });
    expect(() => call([0, 1])).toThrow("matching this tool");
    expect(() => call([9, 1, 2])).toThrow("matching this tool");
    expect(() => parseToolCall("set_request_goal", '{"add_obstacles":[]}')).toThrow("matching this tool");
  });

  test("advertises the case-insensitive case references accepted by the argument validator", () => {
    const tool = AGENT_TOOLS.find(({ function: tool }) => tool.name === "set_request_goal");
    const properties = tool?.function.parameters?.properties as { obstacle_case: { pattern: string } };
    expect(new RegExp(properties.obstacle_case.pattern).test("Case B")).toBe(true);
    expect(new RegExp(properties.obstacle_case.pattern).test("../case_b")).toBe(false);
    expect(parseToolCall("set_request_goal", '{"obstacle_case":"Case B"}')).toMatchObject({ args: { obstacle_case: "Case B" } });
  });

  test.each(["absent", "null"])("normalizes %s assistant content and keeps exact tool IDs and arguments", async (kind) => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      choices: [{ message: {
        role: "assistant", reasoning: "Provider-specific reasoning fixture", tool_calls: [nativeCall],
        ...(kind === "null" ? { content: null } : {}),
      } }],
    }));
    const response = await createProviderFromEnv(groq, transport).complete([], AGENT_TOOLS, signal);
    expect(response).toEqual({ role: "assistant", content: null, tool_calls: [nativeCall] });
  });

  test("replays a contentless Groq goal tool call through the agent with its matching tool result", async () => {
    const goalCall = {
      id: "fc_goal", type: "function", function: { name: "set_request_goal", arguments: '{"preference":"shortest"}' },
    };
    const respond = (message: object) => Response.json({ choices: [{ message }] });
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(respond({ role: "assistant", reasoning: "Provider reasoning fixture", tool_calls: [goalCall] }))
      .mockResolvedValueOnce(respond({ role: "assistant", content: null, tool_calls: [nativeCall] }));
    const result = await runAgent(sceneInput("c"), createProviderFromEnv(groq, transport));
    expect(result).toMatchObject({ status: "infeasible", attempts: 0, diagnostics: { providerRequests: 2 } });
    const secondBody = JSON.parse(String(transport.mock.calls[1][1]?.body));
    expect(secondBody.messages.slice(-2)).toEqual([
      { role: "assistant", content: null, tool_calls: [goalCall] },
      { role: "tool", tool_call_id: "fc_goal", content: '{"ok":true,"data":{"preference":"shortest","obstacles":1}}' },
    ]);
  });

  test("uses a placeholder key in Ollama mode even if a hosted key remains in the environment", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      choices: [{ message: { role: "assistant", content: null, tool_calls: [nativeCall] } }],
    }));
    await createProviderFromEnv({ LLM_PROVIDER: "ollama", LLM_API_KEY: fakeKey }, transport).complete([], AGENT_TOOLS, signal);
    const [url, request] = transport.mock.calls[0];
    expect(String(url)).toBe("http://localhost:11434/v1/chat/completions");
    expect(new Headers(request?.headers).get("authorization")).toBe("Bearer ollama");
  });

  test("surfaces Retry-After and redacts raw provider bodies with SDK retries disabled", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      error: { message: `provider echoed ${fakeKey}` },
    }, { status: 429, headers: { "Retry-After": "2" } }));
    const error = await createProviderFromEnv(groq, transport).complete([], AGENT_TOOLS, signal).catch((reason: unknown) => reason);
    expect(error).toMatchObject({
      issue: "rate_limit", retryable: true, retryAfterMs: 2_000,
      diagnostic: { issue: "rate_limit", httpStatus: 429 },
    });
    expect(String(error)).not.toContain(fakeKey);
    expect(JSON.stringify(error)).not.toContain(fakeKey);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  test("propagates safe first-request HTTP details to agent results and events", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      error: {
        message: `Invalid JSON schema for tool set_request_goal, tools[0].function.parameters: items must be an object. ${fakeKey}`,
        code: "invalid_function_parameters", type: "invalid_request_error",
        param: "tools[0].function.parameters", failed_generation: fakeKey,
      },
    }, { status: 400 }));
    const onEvent = vi.fn();
    const result = await runAgent(sceneInput("a"), createProviderFromEnv(groq, transport), { onEvent });
    const failure = {
      issue: "request", httpStatus: 400, providerCode: "invalid_function_parameters",
      providerType: "invalid_request_error", parameter: "tools[0].function.parameters",
      detail: "The provider rejected an array items definition in a tool schema.",
    };
    expect(result).toMatchObject({
      status: "error", attempts: 0, error: { code: "LLM_FAILURE" },
      diagnostics: { modelTurns: 1, providerRequests: 1, providerFailure: failure },
    });
    expect(onEvent).toHaveBeenCalledWith({ type: "provider_error", turn: 1, failure });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(JSON.stringify({ result, events: onEvent.mock.calls })).not.toContain(fakeKey);
  });

  test("omits arbitrary error codes, types, parameters and values echoed by the provider", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      error: { message: fakeKey, type: fakeKey, code: fakeKey, param: fakeKey },
    }, { status: 401, headers: { "X-Request-Id": fakeKey } }));
    const error = await createProviderFromEnv(groq, transport).complete([], AGENT_TOOLS, signal).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ diagnostic: { issue: "request", httpStatus: 401, detail: "The provider denied authentication or access." } });
    expect(JSON.stringify(error)).not.toContain(fakeKey);
  });
});

describe("Groq navigation tool turns", () => {
  const goal = { id: "g", type: "function", function: { name: "set_request_goal", arguments: "{}" } };
  const completion = (call: object) => Response.json({ choices: [{ message: { role: "assistant", tool_calls: [call] } }] });
  const rejected = () => Response.json({ error: {
    message: "Tool call schema validation failed.", code: "tool_use_failed", type: "invalid_request_error",
    failed_generation: fakeKey,
  } }, { status: 400 });

  test("sends only goal setup initially and offers model-selected planning actions afterwards", async () => {
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(rejected())
      .mockResolvedValueOnce(completion(goal))
      .mockResolvedValueOnce(completion({ ...nativeCall, function: { name: "check_feasibility", arguments: "{}" } }));
    const input = sceneInput("c");
    const result = await runAgent(input, createProviderFromEnv(groq, transport), { wait: async () => {} });
    expect(result).toMatchObject({ status: "infeasible", attempts: 0, diagnostics: { providerRequests: 3, modelTurns: 2 } });
    const bodies = transport.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies[0]).toEqual(bodies[1]);
    expect(bodies[0].messages).toEqual([
      { role: "system", content: expect.stringContaining("Use {}") }, { role: "user", content: input.request },
    ]);
    expect(bodies[0].messages[0].content).not.toMatch(/strategy|check_feasibility|generate_routes|finish/);
    expect(bodies.map((body) => body.tools.map((tool: { function: { name: string } }) => tool.function.name))).toEqual([
      ["set_request_goal"], ["set_request_goal"], ["check_feasibility", "generate_routes", "finish"],
    ]);
    expect(bodies.every((body) => body.tool_choice === undefined)).toBe(true);
  });

  test("stops on the fourth tool_use_failed response without spending a generation attempt or logging provider text", async () => {
    const transport = vi.fn<typeof fetch>().mockImplementation(async () => rejected());
    const wait = vi.fn(async () => {});
    const onEvent = vi.fn();
    const result = await runAgent(sceneInput("a"), createProviderFromEnv(groq, transport), { wait, onEvent });
    expect(result).toMatchObject({ status: "error", attempts: 0, error: { code: "LLM_FAILURE" },
      diagnostics: { modelTurns: 1, providerRequests: 4, attemptedStrategies: [], generation: [],
        providerFailure: { httpStatus: 400, issue: "invalid_response", providerCode: "tool_use_failed",
          detail: "The provider failed to generate a valid native tool call." } },
    });
    expect(wait).toHaveBeenCalledTimes(3);
    expect(transport).toHaveBeenCalledTimes(4);
    expect(JSON.stringify({ result, events: onEvent.mock.calls })).not.toContain(fakeKey);
  });
});

describe("opt-in single-request Groq diagnostic", () => {
  test.each([
    [{ name: fakeKey, arguments: {} }, { finding: "unadvertised_name" }],
    [`<function=set_request_goal>{"preference":"${fakeKey}"}</function>`,
      { finding: "schema_violation", rule: "enum", schemaPath: "#/properties/preference/enum" }],
    [JSON.stringify({ tool_calls: [{ function: { name: "set_request_goal", arguments: { [fakeKey]: 1 } } }] }),
      { count: 1, calls: [{ finding: "schema_violation", rule: "additionalProperties" }] }],
    [{ reason: "Tool call arguments are not valid JSON", attempted_arguments: `{'secret':'${fakeKey}'}` }, { finding: "malformed_arguments" }],
    [{ attempted_arguments: '{"clearance":-1}' },
      { nameReported: false, assumedTool: "set_request_goal", finding: "schema_violation", rule: "minimum" }],
    [{ function: { name: "set_request_goal", arguments: "{}" } }, { finding: "matches_advertised_schema" }],
    [undefined, { finding: "failed_generation_absent" }],
    [fakeKey, { finding: "unrecognized_format" }],
  ])("classifies failed generations without echoing provider text (%#)", async (failedGeneration, expected) => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: {
      message: "Tool call arguments did not match schema.", code: "tool_use_failed", failed_generation: failedGeneration,
    } }, { status: 400 }));
    const summary = await verifyInitialGroqTurn(groq, transport);
    expect(summary).toMatchObject({ outcome: "provider_error", generation: expected });
    expect(JSON.stringify(summary)).not.toContain(fakeKey);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  test("checks a successful first call without executing it or making a second request", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ choices: [{ message: {
      role: "assistant", content: fakeKey, tool_calls: [
        { ...nativeCall, function: { name: "set_request_goal", arguments: '{"preference":"shortest"}' } },
      ],
    } }] }));
    const summary = await verifyInitialGroqTurn(groq, transport);
    expect(summary).toEqual({ outcome: "completion", count: 1,
      calls: [{ finding: "matches_advertised_schema", tool: "set_request_goal" }] });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  test("refuses a different provider destination before transport", async () => {
    const transport = vi.fn<typeof fetch>();
    await expect(verifyInitialGroqTurn({ ...groq, LLM_BASE_URL: "https://example.invalid/v1" }, transport))
      .rejects.toThrow("Groq GPT-OSS");
    expect(transport).not.toHaveBeenCalled();
  });
});
