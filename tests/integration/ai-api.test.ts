import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { ProviderFailure } from "../../src/llm-provider.ts";
import type { AssistantMessage, ModelMessage } from "../../src/llm-provider.ts";
import { createAiService } from "../../src/studio/ai/service.ts";
import { runStudioAgent } from "../../src/studio/ai/run.ts";
import { startAiWorker } from "../../src/studio/ai/worker.ts";
import { SCENE_BYTE_LIMIT } from "../../src/studio/contracts.ts";
import { defaultScene, presets } from "../../src/studio/presets.ts";
import { adaptiveModel, reply } from "../helpers/agent-model.ts";

const offlineEnv = { AEROPATH_AI_ENABLED: "1", LLM_PROVIDER: "ollama" };
const endpoint = "http://localhost:3000/api/navigation/ai";
const validInput = { scene: defaultScene, prompt: "Raise minimum clearance to one metre." };
const request = (value: unknown = validInput, headers?: HeadersInit) => {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  return new Request(endpoint, { method: "POST", body: JSON.stringify(value), headers: requestHeaders });
};
const mockFailure = { code: "AI_PROVIDER_FAILED", message: "Try Manual mode.", events: [] };

describe("studio AI request boundary", () => {
  test("defaults to disabled, keeps Vercel manual-only, and omits provider configuration", async () => {
    const run = vi.fn().mockResolvedValue(mockFailure);
    const service = createAiService(run);
    expect(await service.status({}).json()).toMatchObject({ available: false });
    expect(await service.status(offlineEnv).json()).toEqual({ available: true });
    const disabled = await service.navigate(request(), {});
    expect(disabled.status).toBe(503);
    const vercel = { ...offlineEnv, VERCEL: "1" };
    expect(await service.status(vercel).json()).toMatchObject({ available: false });
    expect(await service.navigate(request(), vercel)).toMatchObject({ status: 503 });
    expect(run).not.toHaveBeenCalled();
  });

  test("rejects cross-origin and same-site browser requests", async () => {
    const run = vi.fn().mockResolvedValue(mockFailure);
    const service = createAiService(run);
    const differentOrigin = await service.navigate(request(validInput, { origin: "https://elsewhere.example" }), offlineEnv);
    const sameSite = await service.navigate(request(validInput, { "Sec-Fetch-Site": "same-site" }), offlineEnv);
    expect(differentOrigin.status).toBe(403);
    expect(sameSite.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });

  test("validates limits, rejects request-supplied provider settings and reports malformed JSON", async () => {
    const run = vi.fn();
    const service = createAiService(run);
    for (const input of [
      { ...validInput, apiKey: "unused" },
      { ...validInput, prompt: "a".repeat(2001) },
      { ...validInput, scene: { ...defaultScene, obstacles: Array.from({ length: 101 }, (_, ix) => ({
        ...defaultScene.obstacles[0], id: `Obstacle ${ix}`,
      })) } },
    ]) {
      const response = await service.navigate(request(input), offlineEnv);
      expect(response.status).toBe(400);
    }
    const malformed = new Request(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
    expect(await service.navigate(malformed, offlineEnv)).toMatchObject({ status: 400 });
    expect(run).not.toHaveBeenCalled();
  });

  test("bounds the actual request stream even with no content length", async () => {
    const run = vi.fn();
    const service = createAiService(run);
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(SCENE_BYTE_LIMIT));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    });
    const streaming = new Request(endpoint, {
      method: "POST", headers: { "content-type": "application/json" }, body, duplex: "half",
    } as RequestInit);
    expect(await service.navigate(streaming, offlineEnv)).toMatchObject({ status: 413 });
    expect(run).not.toHaveBeenCalled();
  });

  test("rate-limits a trusted client, with a rolling reset", async () => {
    let now = 10_000;
    const run = vi.fn().mockResolvedValue(mockFailure);
    const service = createAiService(run, { now: () => now });
    const env = { ...offlineEnv, AEROPATH_TRUSTED_IP_HEADER: "x-test-client-ip" };
    for (let i = 0; i < 4; i++) {
      expect(await service.navigate(request(validInput, { "x-test-client-ip": "192.0.2.1" }), env)).toMatchObject({ status: 502 });
    }
    const blocked = await service.navigate(request(validInput, { "x-test-client-ip": "192.0.2.1" }), env);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("60");
    expect(await service.navigate(request(validInput, { "x-test-client-ip": "192.0.2.2" }), env)).toMatchObject({ status: 502 });
    now += 60_000;
    expect(await service.navigate(request(validInput, { "x-test-client-ip": "192.0.2.1" }), env)).toMatchObject({ status: 502 });
    expect(run).toHaveBeenCalledTimes(6);
  });

  test("enforces the global budget across clients and ignores unconfigured address headers", async () => {
    const run = vi.fn().mockResolvedValue(mockFailure);
    const env = { ...offlineEnv, AEROPATH_TRUSTED_IP_HEADER: "x-test-client-ip" };
    const proxy = createAiService(run);
    const direct = createAiService(run);
    for (let client = 1; client <= 21; client++) {
      const headers = { "x-test-client-ip": `192.0.2.${client}`, "x-forwarded-for": `192.0.2.${client}` };
      expect(await proxy.navigate(request(validInput, headers), env)).toMatchObject({ status: client <= 20 ? 502 : 429 });
      expect(await direct.navigate(request(validInput, headers), offlineEnv)).toMatchObject({ status: client <= 4 ? 502 : 429 });
    }
    expect(run).toHaveBeenCalledTimes(24);
  });

  test("caps concurrent work before invoking the worker and releases capacity", async () => {
    const resolvers: (() => void)[] = [];
    const run = vi.fn(() => new Promise<typeof mockFailure>((resolve) => resolvers.push(() => resolve(mockFailure))));
    const service = createAiService(run);
    const work = [service.navigate(request(), offlineEnv), service.navigate(request(), offlineEnv)];
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    const busy = await service.navigate(request(), offlineEnv);
    expect(busy.status).toBe(429);
    expect(busy.headers.has("retry-after")).toBe(true);
    resolvers.splice(0).forEach((resolve) => resolve());
    await Promise.all(work);
    const replacement = service.navigate(request(), offlineEnv);
    await vi.waitFor(() => expect(resolvers).toHaveLength(1));
    resolvers[0]();
    expect(await replacement).toMatchObject({ status: 502 });
    expect(run).toHaveBeenCalledTimes(3);
  });

  test("aborts the runner at the request deadline and returns a safe timeout", async () => {
    const run = vi.fn((_input: unknown, signal: AbortSignal) => new Promise<never>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("private mock error")), { once: true });
    }));
    const service = createAiService(run, { timeoutMs: 40 });
    const response = await service.navigate(request(), offlineEnv);
    expect(response.status).toBe(504);
    expect(await response.text()).not.toContain("private mock error");
    expect(run).toHaveBeenCalledTimes(1);
  });

  test("cancels execution when its client disconnects", async () => {
    const controller = new AbortController();
    const run = vi.fn((_input: unknown, signal: AbortSignal) => new Promise<never>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("disconnected")), { once: true });
    }));
    const service = createAiService(run);
    const result = service.navigate(new Request(request(), { signal: controller.signal }), offlineEnv);
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    controller.abort();
    expect(await result).toMatchObject({ status: 499 });
  });
});

describe("studio AI native tools", () => {
  test("resolves a catalog preset and returns a proof without a search attempt", async () => {
    const plan = await runStudioAgent(validInput, adaptiveModel({ obstacle_case: "impossible-crossing", clearance: 1 }));
    expect(plan).toMatchObject({ plan: {
      status: "infeasible", attempts: 0, proof: { code: "WALL_SEPARATES_START_GOAL" },
      scene: { id: defaultScene.id, clearance: 1, obstacles: presets.at(-1)!.scene.obstacles },
      events: expect.arrayContaining([{ at: expect.any(String), type: "tool_call", detail: {
        tool: "set_request_goal", turn: 1, retry: null,
      } }]),
    } });
  });

  test("rejects out-of-limit edits before generating routes", async () => {
    const refusal = await runStudioAgent(validInput, adaptiveModel({ max_altitude: 2_000 }));
    expect(refusal).toMatchObject({ code: "AI_INVALID_CHANGE" });
    expect(JSON.stringify(refusal)).not.toContain("2000");
  });

  test("limits provider retries and redacts provider diagnostics", async () => {
    const complete = vi.fn().mockRejectedValue(new ProviderFailure("server", 1, {
      detail: "private mock provider response", httpStatus: 500, providerCode: "private payload",
    }));
    const refusal = await runStudioAgent(validInput, { complete });
    expect(refusal).toMatchObject({ code: "AI_PROVIDER_FAILED", events: expect.arrayContaining([{
      at: expect.any(String), type: "provider_error", detail: { turn: 1, issue: "server", status: 500 },
    }]) });
    expect(complete).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(refusal)).not.toContain("private");
  });

  test("caps total provider requests independently of retries", async () => {
    const complete = vi.fn();
    let calls = 0;
    const plan = await runStudioAgent({ ...validInput, scene: { ...presets[2].scene, clearance: 0.8 } }, {
      async complete(messages) {
        complete();
        if (++calls % 3 !== 0) throw new ProviderFailure("server", 1);
        return adaptiveModel().complete(messages, [], new AbortController().signal);
      },
    });
    expect(plan).toMatchObject({ code: "AI_PROVIDER_FAILED" });
    expect(complete).toHaveBeenCalledTimes(20);
  });
});

describe("Node AI worker with an offline HTTP transport", () => {
  beforeAll(() => execFileSync(process.execPath, ["scripts/build-ai-worker.mjs"]));

  async function mockProvider(handle: RequestListener, run: (url: string) => Promise<void>) {
    const server = createServer(handle);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Mock provider did not start.");
    try {
      await run(`http://127.0.0.1:${address.port}/v1`);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  }

  test("processes real SDK tool requests in an isolated worker against a loopback mock", async () => {
    let requestCount = 0;
    const mock = (incoming: IncomingMessage, outgoing: ServerResponse) => {
      let input = "";
      incoming.setEncoding("utf8").on("data", (chunk: string) => { input += chunk; });
      incoming.on("end", async () => {
        requestCount++;
        const { messages } = JSON.parse(input) as { messages: ModelMessage[] };
        const model = adaptiveModel({ clearance: 1 });
        let message: AssistantMessage;
        try {
          message = await model.complete(messages, [], new AbortController().signal);
        } catch {
          message = reply("finish");
        }
        outgoing.setHeader("Content-Type", "application/json");
        outgoing.end(JSON.stringify({ choices: [{ message }] }));
      });
    };
    await mockProvider(mock, async (baseUrl) => {
      const service = createAiService(startAiWorker);
      const response = await service.navigate(request(), { ...offlineEnv, LLM_BASE_URL: baseUrl });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        plan: { scene: { clearance: 1 }, routes: expect.any(Array), status: "ok" },
      });
    });
    expect(requestCount).toBeGreaterThan(3);
    expect(requestCount).toBeLessThanOrEqual(20);
  });

  test("terminates a worker waiting on the mock provider", async () => {
    const stalls = vi.fn<RequestListener>();
    await mockProvider(stalls, async (baseUrl) => {
      const service = createAiService(startAiWorker, { timeoutMs: 2_500 });
      const response = await service.navigate(request(), { ...offlineEnv, LLM_BASE_URL: baseUrl });
      expect(response.status).toBe(504);
      expect(stalls).toHaveBeenCalledTimes(1);
    });
  });
});
