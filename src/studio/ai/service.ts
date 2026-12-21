import { isIP } from "node:net";
import { readProviderConfig } from "../../llm-provider.ts";
import { SCENE_BYTE_LIMIT, aiRequestSchema } from "../contracts.ts";
import type { AiReply, AiRequestInput } from "./run.ts";

const PER_CLIENT_LIMIT = 4;
const GLOBAL_LIMIT = 20;
const CONCURRENT_LIMIT = 2;
const WINDOW_MS = 60_000;
const TIMEOUT_MS = 30_000;

type Env = Readonly<Record<string, string | undefined>>;
type Run = (input: AiRequestInput, signal: AbortSignal, env: Env) => Promise<AiReply>;

function reply(value: unknown, status = 200, retryAfter?: number) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (retryAfter) headers.set("Retry-After", String(retryAfter));
  return Response.json(value, { status, headers });
}

function failure(code: string, message: string, status: number, retryAfter?: number) {
  return reply({ code, message }, status, retryAfter);
}

function available(env: Env): boolean {
  if (env.VERCEL === "1" || env.AEROPATH_AI_ENABLED !== "1") return false;
  try {
    readProviderConfig(env);
    return true;
  } catch {
    return false;
  }
}

function sameOrigin(request: Request, env: Env): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site" || fetchSite === "same-site") return false;
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  try {
    return origin === new URL(env.AEROPATH_AI_ORIGIN?.trim() || request.url).origin;
  } catch {
    return false;
  }
}

function clientKey(request: Request, env: Env): string {
  const header = env.AEROPATH_TRUSTED_IP_HEADER?.trim();
  if (!header || !/^[\w-]+$/.test(header)) return "anonymous";
  const value = request.headers.get(header)?.trim();
  if (!value || value.includes("%")) return "anonymous";
  const addressType = isIP(value);
  if (addressType === 4) return value;
  return addressType === 6 ? new URL(`http://[${value}]`).hostname : "anonymous";
}

class OversizeBody extends Error {}

async function readJson(request: Request, signal: AbortSignal): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > SCENE_BYTE_LIMIT) throw new OversizeBody();
  if (!request.body) throw new Error("Missing request body.");
  signal.throwIfAborted();
  const reader = request.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let raw = "";
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > SCENE_BYTE_LIMIT) throw new OversizeBody();
      raw += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode());
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

export function createAiService(
  run: Run,
  { now = () => performance.now(), timeoutMs = TIMEOUT_MS }: { now?: () => number; timeoutMs?: number } = {},
) {
  let active = 0;
  const admissions: { client: string; time: number }[] = [];

  return {
    status(env: Env) {
      const enabled = available(env);
      return reply(enabled ? { available: true } : { available: false, message: "AI mode is not configured. Manual mode is ready." });
    },
    async navigate(request: Request, env: Env) {
      if (!sameOrigin(request, env)) return failure("AI_ORIGIN", "Send AI requests from this studio.", 403);
      if (!available(env)) return failure("AI_UNAVAILABLE", "AI mode is not configured. Use Manual mode to plan routes.", 503);
      if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        return failure("AI_MEDIA_TYPE", "Send a JSON scene and prompt.", 415);
      }
      const client = clientKey(request, env);
      const time = now();
      while (admissions[0]?.time <= time - WINDOW_MS) admissions.shift();
      const clientAdmissions = admissions.filter((entry) => entry.client === client);
      const limitedUntil = Math.max(
        admissions.length >= GLOBAL_LIMIT ? admissions[0].time + WINDOW_MS : time,
        clientAdmissions.length >= PER_CLIENT_LIMIT ? clientAdmissions[0].time + WINDOW_MS : time,
      );
      if (limitedUntil > time) {
        const seconds = Math.ceil((limitedUntil - time) / 1_000);
        return failure("AI_RATE_LIMIT", "The assistant reached its request limit. Try again soon.", 429, seconds);
      }
      if (active >= CONCURRENT_LIMIT) return failure("AI_BUSY", "The assistant is busy. Try again shortly.", 429, 2);
      admissions.push({ client, time });
      active++;
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]);
      const interrupted = () => request.signal.aborted
        ? failure("AI_CANCELLED", "The assistant request was cancelled.", 499)
        : failure("AI_TIMEOUT", "The assistant reached its time limit. Manual mode is ready.", 504);
      try {
        let raw: unknown;
        try {
          raw = await readJson(request, signal);
        } catch (error) {
          if (signal.aborted) return interrupted();
          return error instanceof OversizeBody
            ? failure("AI_BODY_TOO_LARGE", "The request exceeds 128 KiB.", 413)
            : failure("AI_INVALID_JSON", "Send valid JSON.", 400);
        }
        const input = aiRequestSchema.safeParse(raw);
        if (!input.success) {
          const issue = input.error.issues[0];
          return failure("AI_INVALID_INPUT", `Check ${issue.path.length ? issue.path.join(".") : "the scene and prompt"} and try again.`, 400);
        }
        const result = await run(input.data, signal, env);
        if (signal.aborted) return interrupted();
        if ("plan" in result) return reply(result);
        return reply(result, result.code === "AI_INVALID_CHANGE" ? 422 : 502);
      } catch {
        if (signal.aborted) return interrupted();
        return failure("AI_FAILED", "The assistant could not complete the run. Manual mode is ready.", 502);
      } finally {
        active--;
      }
    },
  };
}
