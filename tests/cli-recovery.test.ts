import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runCli } from "../src/cli.ts";
import * as serializer from "../src/result.ts";
import * as schema from "../src/result-schema.ts";
import { adaptiveModel } from "./helpers/agent-model.ts";

let dir: string;
let out: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "cli-recovery-"));
  out = join(dir, "result");
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const invoke = () => runCli(["--scene", fileURLToPath(new URL("../fixtures/scenes/scene_a.json", import.meta.url)),
  "--request", "Plan", "--out", out], { model: adaptiveModel(), stderr: vi.fn() });

test.each(["serialization", "schema mismatch", "validator exception"])("recovers a %s failure once", async (fault) => {
  if (fault === "serialization") vi.spyOn(serializer, "serializeResult").mockImplementationOnce(() => { throw new Error("private"); });
  if (fault === "schema mismatch") vi.spyOn(schema, "validateResult").mockReturnValueOnce(false);
  if (fault === "validator exception") vi.spyOn(schema, "validateResult").mockImplementationOnce(() => { throw new Error("private"); });
  expect(await invoke()).toBe(0);
  const result = JSON.parse(await readFile(out, "utf8"));
  expect(result).toMatchObject({ status: "error", scene_id: "A", attempts: 4, max_attempts: 12,
    error: { code: "OTHER" }, constraints_applied: null, routes: [], recommended_route_id: null });
  expect(schema.validateResult(result)).toBe(true);
  expect(await readFile(out + ".jsonl", "utf8")).not.toContain("private");
});

test("preserves prior output when both validations fail", async () => {
  const validate = vi.spyOn(schema, "validateResult").mockReturnValue(false);
  await writeFile(out, "prior contents");
  expect(await invoke()).not.toBe(0);
  expect(validate).toHaveBeenCalledTimes(2);
  expect(await readFile(out, "utf8")).toBe("prior contents");
  expect(await readFile(out + ".jsonl", "utf8")).not.toContain('"type":"result_written"');
});
