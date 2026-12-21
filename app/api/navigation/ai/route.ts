import "server-only";
import { createAiService } from "../../../../src/studio/ai/service.ts";
import { startAiWorker } from "../../../../src/studio/ai/worker.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const assistant = createAiService(startAiWorker);

export function GET() {
  return assistant.status(process.env);
}

export function POST(request: Request) {
  return assistant.navigate(request, process.env);
}
