import { resolve } from "node:path";
import { Worker } from "node:worker_threads";
import type { AiReply, AiRequestInput } from "./run.ts";

export function startAiWorker(input: AiRequestInput, signal: AbortSignal, env: Readonly<Record<string, string | undefined>>): Promise<AiReply> {
  signal.throwIfAborted();
  return new Promise((fulfill, reject) => {
    const worker = new Worker(resolve(process.cwd(), "dist/aeropath-ai-worker.mjs"), {
      workerData: input,
      env: {
        LLM_PROVIDER: env.LLM_PROVIDER ?? "",
        LLM_MODEL: env.LLM_MODEL ?? "",
        LLM_BASE_URL: env.LLM_BASE_URL ?? "",
        LLM_API_KEY: env.LLM_API_KEY ?? "",
      },
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 256 },
    });
    let settled = false;
    function finish(error: Error | null, result?: AiReply) {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", cancel);
      worker.removeAllListeners("message");
      worker.removeAllListeners("exit");
      // Keep the error listener until termination in case the worker also crashes.
      void worker.terminate().catch(() => {}).then(() => {
        if (error) reject(error);
        else if (result) fulfill(result);
      });
    }
    function cancel() {
      finish(new Error("AI worker cancelled."));
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.once("message", (result: AiReply) => finish(null, result));
    worker.once("error", () => finish(new Error("AI worker failed.")));
    worker.once("exit", () => finish(new Error("AI worker exited before returning a result.")));
  });
}
