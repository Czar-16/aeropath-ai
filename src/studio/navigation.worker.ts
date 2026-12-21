import { studioSceneSchema } from "./contracts.ts";
import type { StudioScene } from "./contracts.ts";
import { planScene } from "./plan.ts";
import type { Plan } from "./plan.ts";

export type WorkerRequest = { job: number; scene: StudioScene; kind: "plan" | "compare" };
export type Comparison = { shortest: Plan; clearance: Plan };
export type WorkerReply =
  | { job: number; kind: "plan"; plan: Plan }
  | { job: number; kind: "compare"; comparison: Comparison }
  | { job: number; kind: "error"; message: string };

const worker = self as unknown as {
  onmessage: (message: MessageEvent<WorkerRequest>) => void;
  postMessage: (reply: WorkerReply) => void;
};

worker.onmessage = ({ data }) => {
  try {
    const scene = studioSceneSchema.parse(data.scene);
    if (data.kind === "compare") {
      worker.postMessage({ job: data.job, kind: "compare", comparison: {
        shortest: planScene({ ...scene, preference: "shortest" }),
        clearance: planScene({ ...scene, preference: "clearance" }),
      } });
    } else {
      worker.postMessage({ job: data.job, kind: "plan", plan: planScene(scene) });
    }
  } catch {
    worker.postMessage({ job: data.job, kind: "error", message: "The planner could not complete this run." });
  }
};
