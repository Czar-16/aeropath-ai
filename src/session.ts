import { writeAtomic } from "./atomic-file.ts";
import { constants } from "node:fs";
import { lstat, mkdir, open, realpath, rmdir } from "node:fs/promises";
import { z } from "zod";
import { runAgent } from "./agent.ts";
import type { AgentOptions, AgentResult } from "./agent.ts";
import { boundsSchema, effectiveConstraintsSchema, obstacleSchema, sceneSchema } from "./contracts.ts";
import type { ToolCallingModel } from "./llm-provider.ts";

export const sessionSchema = z.strictObject({
  version: z.literal(1),
  scene_id: sceneSchema.shape.id,
  constraints: effectiveConstraintsSchema.extend({
    bounds: boundsSchema.strict(),
    obstacles: z.array(obstacleSchema.strict()),
  }).strict(),
});
export type NavigationSession = z.infer<typeof sessionSchema>;

const messages = {
  SCENE_READ_FAILED: "Could not read the scene file.",
  INVALID_SCENE_JSON: "The scene file contains invalid JSON.",
  INVALID_SCENE: "The scene does not match the scene contract.",
  SESSION_READ_FAILED: "Could not read the session file.",
  INVALID_SESSION_JSON: "The session file contains invalid JSON.",
  INVALID_SESSION: "The session does not match the version 1 contract.",
  UNSUPPORTED_SESSION_VERSION: "This session version is unsupported.",
  SCENE_MISMATCH: "The session belongs to a different scene ID.",
  SESSION_BUSY: "The session lock already exists.",
  SESSION_LOCK_FAILED: "Could not acquire the session lock.",
  SESSION_UNLOCK_FAILED: "Could not remove the session lock.",
  SESSION_WRITE_FAILED: "Could not save the updated session.",
} as const;

type ErrorCode = keyof typeof messages;
export interface NavigationFileError {
  code: ErrorCode;
  message: string;
  fsCode?: string;
}

function fsCode(error: unknown) {
  if (error instanceof Error && "code" in error && typeof error.code === "string") return error.code;
}

class FileFailure extends Error {
  readonly detail: NavigationFileError;

  constructor(code: ErrorCode, cause?: unknown) {
    super(messages[code]);
    const fs = fsCode(cause);
    this.detail = { code, message: this.message, ...(fs && { fsCode: fs }) };
  }
}

async function readJsonFile(path: string, source: "scene" | "session"): Promise<unknown> {
  let text: string;
  try {
    await using file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    if (!(await file.stat()).isFile()) throw new Error("Expected a regular file.");
    text = await file.readFile("utf8");
  } catch (error) {
    if (source === "session" && fsCode(error) === "ENOENT") return undefined;
    throw new FileFailure(source === "scene" ? "SCENE_READ_FAILED" : "SESSION_READ_FAILED", error);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new FileFailure(source === "scene" ? "INVALID_SCENE_JSON" : "INVALID_SESSION_JSON");
  }
}

// A session reached through a symlink must lock and replace its target.
// A dangling link is an existing, unreadable session entry.
async function sessionDestination(path: string) {
  try {
    const entry = await lstat(path).catch((error: unknown) => {
      if (fsCode(error) !== "ENOENT") throw error;
    });
    return entry?.isSymbolicLink() ? await realpath(path) : path;
  } catch (error) {
    throw new FileFailure("SESSION_READ_FAILED", error);
  }
}

async function loadSession(path: string, initial: NavigationSession): Promise<NavigationSession> {
  const raw = await readJsonFile(path, "session");
  if (raw === undefined) return initial;
  const header = z.object({ version: z.number().int() }).safeParse(raw);
  if (header.success && header.data.version !== 1) throw new FileFailure("UNSUPPORTED_SESSION_VERSION");
  const parsed = sessionSchema.safeParse(raw);
  if (!parsed.success) throw new FileFailure("INVALID_SESSION");
  if (parsed.data.scene_id !== initial.scene_id) throw new FileFailure("SCENE_MISMATCH");
  return parsed.data;
}

async function saveSession(path: string, sceneId: string, constraints: AgentResult["effectiveConstraints"]) {
  const parsed = sessionSchema.safeParse({ version: 1, scene_id: sceneId, constraints });
  if (!parsed.success) throw new FileFailure("SESSION_WRITE_FAILED");
  try {
    await writeAtomic(path, JSON.stringify(parsed.data, null, 2) + "\n");
  } catch (error) {
    throw new FileFailure("SESSION_WRITE_FAILED", error);
  }
}

export type SessionEvent =
  | { type: "scene_loading" | "scene_loaded" }
  | { type: "session_initialized"; persistent: boolean }
  | { type: "session_restored" | "session_saved" | "session_save_skipped" }
  | { type: "file_error"; code: ErrorCode };

function recoverId(raw: unknown): string | undefined {
  const id = sceneSchema.shape.id.safeParse(raw && typeof raw === "object" && "id" in raw ? raw.id : null);
  return id.success ? id.data : undefined;
}

/** Error responses can retain an identifiable scene even if its constraints are malformed. */
export async function recoverSceneId(path: string) {
  try {
    return recoverId(await readJsonFile(path, "scene"));
  } catch {
    return undefined;
  }
}

export interface NavigationRequest {
  scenePath: string;
  request: string;
  sessionPath?: string;
}

export type NavigationExecution =
  | { kind: "navigation"; sceneId: string; result: AgentResult }
  | { kind: "file_error"; error: NavigationFileError; sceneId?: string; result?: AgentResult };

/** One request per invocation. On a persistence error, result (if present) is the completed in-memory run. */
export async function runNavigationRequest(
  input: NavigationRequest, model: ToolCallingModel, options: AgentOptions & { onSessionEvent?: (event: SessionEvent) => void } = {},
): Promise<NavigationExecution> {
  let sceneId: string | undefined;
  let result: AgentResult | undefined;
  try {
    options.onSessionEvent?.({ type: "scene_loading" });
    const raw = await readJsonFile(input.scenePath, "scene");
    sceneId = recoverId(raw);
    const scene = sceneSchema.safeParse(raw);
    if (!scene.success) throw new FileFailure("INVALID_SCENE");
    const { id, ...constraints } = scene.data;
    sceneId = id;
    options.onSessionEvent?.({ type: "scene_loaded" });
    const run = (state: NavigationSession) =>
      runAgent({ request: input.request, scenePath: input.scenePath, constraints: state.constraints }, model, options);
    const initial: NavigationSession = { version: 1, scene_id: id, constraints };
    if (input.sessionPath === undefined) {
      options.onSessionEvent?.({ type: "session_initialized", persistent: false });
      return { kind: "navigation", sceneId, result: await run(initial) };
    }
    if (!input.sessionPath.trim()) throw new FileFailure("SESSION_READ_FAILED");

    const path = await sessionDestination(input.sessionPath);
    const lockPath = path + ".lock";
    await mkdir(lockPath, { mode: 0o700 }).catch((error: unknown) => {
      throw new FileFailure(fsCode(error) === "EEXIST" ? "SESSION_BUSY" : "SESSION_LOCK_FAILED", error);
    });
    try {
      const state = await loadSession(path, initial);
      options.onSessionEvent?.(state === initial ? { type: "session_initialized", persistent: true } : { type: "session_restored" });
      result = await run(state);
      if (result.status === "error") {
        options.onSessionEvent?.({ type: "session_save_skipped" });
      } else {
        await saveSession(path, sceneId, result.effectiveConstraints);
        options.onSessionEvent?.({ type: "session_saved" });
      }
    } finally {
      await rmdir(lockPath).catch((error: unknown) => { throw new FileFailure("SESSION_UNLOCK_FAILED", error); });
    }
    return { kind: "navigation", sceneId, result };
  } catch (error) {
    if (!(error instanceof FileFailure)) throw error;
    options.onSessionEvent?.({ type: "file_error", code: error.detail.code });
    return { kind: "file_error", error: error.detail, sceneId, result };
  }
}
