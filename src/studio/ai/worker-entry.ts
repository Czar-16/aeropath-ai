import { parentPort, workerData } from "node:worker_threads";
import { createProviderFromEnv } from "../../llm-provider.ts";
import { runStudioAgent } from "./run.ts";
import type { AiReply, AiRequestInput } from "./run.ts";

if (!parentPort) throw new Error("The AI worker must run in a worker thread.");
let response: AiReply;
try {
  response = await runStudioAgent(workerData as AiRequestInput, createProviderFromEnv(process.env));
} catch {
  response = {
    code: "AI_WORKER_FAILED",
    message: "The assistant could not complete the run. Manual planning is available.",
    events: [],
  };
}
parentPort.postMessage(response);
