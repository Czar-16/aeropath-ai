import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { config } from "dotenv";
import { writeAtomic } from "./atomic-file.ts";
import { parseArguments, usage } from "./cli-arguments.ts";
import { checkPaths } from "./cli-paths.ts";
import { ExecutionLog } from "./execution-log.ts";
import { createProviderFromEnv, ProviderFailure } from "./llm-provider.ts";
import type { ToolCallingModel } from "./llm-provider.ts";
import { errorResult, serializeResult } from "./result.ts";
import { validateResult } from "./result-schema.ts";
import { recoverSceneId, runNavigationRequest } from "./session.ts";
import type { NavigationExecution } from "./session.ts";
import type { AgentOptions } from "./agent.ts";

interface CliOptions {
  model?: ToolCallingModel;
  env?: Record<string, string | undefined>;
  agentOptions?: Pick<AgentOptions, "search" | "wait">;
  stderr?: (message: string) => void;
  stdout?: (message: string) => void;
}

function configuredModel(options: CliOptions, log: ExecutionLog): ToolCallingModel {
  // Load configuration only once a valid scene and session actually need a model.
  let model: ToolCallingModel | undefined;
  return {
    async complete(messages, tools, signal) {
      if (!model) {
        if (options.model) {
          model = options.model;
          log.record({ type: "provider_configured", provider: "injected" });
        } else {
          try {
            const env = options.env ?? { ...process.env };
            if (!options.env) config({ path: fileURLToPath(new URL("../.env", import.meta.url)), processEnv: env, quiet: true });
            const configured = createProviderFromEnv(env);
            const { provider, model: name } = configured;
            model = configured;
            const key = env.LLM_API_KEY?.trim();
            log.record({ type: "provider_configured", provider, model: key && name.includes(key) ? "[redacted]" : name });
          } catch {
            log.record({ type: "provider_configuration_failed" });
            throw new ProviderFailure("configuration");
          }
        }
      }
      return model.complete(messages, tools, signal);
    },
  };
}

function encodeResult(result: ReturnType<typeof serializeResult>, log: ExecutionLog, fallback: boolean) {
  let json: string;
  try {
    json = JSON.stringify(result, null, 2) + "\n";
  } catch {
    log.record({ type: "serialization_failed", fallback });
    return undefined;
  }
  let valid = false;
  try {
    valid = validateResult(JSON.parse(json));
  } catch {
    log.record({ type: "schema_validator_failed", fallback });
  }
  log.record({ type: "schema_validation", status: result.status, valid, fallback });
  return valid ? json : undefined;
}

export async function runCli(args: readonly string[], options: CliOptions = {}): Promise<number> {
  const diagnostic = options.stderr ?? console.error;
  const { values, error, help } = parseArguments(args);
  if (help) {
    (options.stdout ?? console.log)(usage);
    return 0;
  }
  const [out] = values.out;
  if (!out?.trim() || new Set(values.out).size !== 1) {
    diagnostic("A single unambiguous --out path is required. See --help for usage.");
    return 2;
  }

  const logPaths = values.log.length ? values.log.filter((path) => path.trim()) : [out + ".jsonl"];
  const paths = await checkPaths(out, values.scene.filter(Boolean), values.session.filter(Boolean), logPaths);
  if (paths.logUnavailable) diagnostic("Execution log destination could not be resolved.");
  const log = new ExecutionLog(paths.log && !paths.logUnavailable && logPaths.length === 1 ? paths.logPath : undefined, diagnostic);
  const finish = (exitCode: number, status: string) => {
    log.record({ type: "run_finished", status, exit_code: exitCode });
    return exitCode;
  };
  try {
    log.record({ type: "run_initialized", session_requested: values.session.length > 0 });
    if (!paths.out) {
      diagnostic("The output destination conflicts with a protected path or cannot be resolved safely.");
      return finish(2, "output_unavailable");
    }
    const request = values.request[0] ?? "";
    const scenePath = values.scene[0];
    let sceneId: string | undefined;
    let attempts = 0;
    let result: ReturnType<typeof serializeResult>;
    const inputError = error ?? (!paths.session || !paths.log ? "File destinations conflict or cannot be resolved safely." : undefined);
    if (inputError) {
      if (scenePath && values.scene.length === 1) sceneId = await recoverSceneId(scenePath);
      log.record({ type: "input_error", message: inputError });
      result = errorResult(sceneId, request, { code: "MALFORMED_INPUT", message: inputError });
    } else {
      let execution: NavigationExecution | undefined;
      try {
        execution = await runNavigationRequest({
          scenePath, request, sessionPath: values.session[0],
        }, configuredModel(options, log), { ...options.agentOptions,
          onEvent(event) {
            if (event.type === "generation_attempt") attempts = event.attempt;
            log.agent(event);
          },
          onSessionEvent: (event) => log.record(event),
        });
        sceneId = execution.sceneId;
        result = serializeResult(execution, request);
      } catch {
        const message = execution ? "The navigation result could not be serialized safely." : "Navigation execution failed.";
        log.record({ type: execution ? "serialization_failed" : "navigation_failed" });
        sceneId ??= await recoverSceneId(scenePath);
        result = errorResult(sceneId, request, { code: "OTHER", message }, { attempts, effectiveConstraints: null });
      }
    }
    let json = encodeResult(result, log, false);
    if (json === undefined) {
      result = errorResult(sceneId, request, {
        code: "OTHER", message: "The navigation result could not be encoded as schema-valid JSON.",
      }, { attempts, effectiveConstraints: null });
      json = encodeResult(result, log, true);
      if (json === undefined) {
        diagnostic("The result and error response failed schema validation.");
        return finish(1, "validation_failed");
      }
    }
    try {
      await mkdir(dirname(paths.outputPath), { recursive: true });
      await writeAtomic(paths.outputPath, json);
    } catch {
      diagnostic("Could not write the validated result file.");
      log.record({ type: "result_write_failed", status: result.status });
      return finish(1, "write_failed");
    }
    log.record({ type: "result_written", status: result.status });
    return finish(0, result.status);
  } catch {
    diagnostic("Execution failed before a validated result could be written.");
    return finish(1, "execution_failed");
  } finally {
    log.close();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await runCli(process.argv.slice(2)).catch(() => {
    console.error("Could not initialize the navigation CLI.");
    return 1;
  });
}
