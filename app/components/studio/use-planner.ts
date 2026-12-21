"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkerReply, WorkerRequest } from "../../../src/studio/navigation.worker.ts";
import type { StudioScene } from "../../../src/studio/contracts.ts";

interface ActiveJob {
  worker: Worker;
  timer?: ReturnType<typeof setTimeout>;
  settle: (reply: WorkerReply | null) => void;
}

export function usePlanner() {
  const running = useRef<ActiveJob | null>(null);
  const nextJob = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const release = useCallback((reply: WorkerReply | null = null) => {
    const active = running.current;
    if (!active) return;
    running.current = null;
    clearTimeout(active.timer);
    active.worker.terminate();
    active.settle(reply);
  }, []);
  useEffect(() => () => release(), [release]);

  const cancel = useCallback(() => {
    release();
    setBusy(false);
    setError(null);
  }, [release]);

  const run = useCallback(async (scene: StudioScene, kind: WorkerRequest["kind"] = "plan") => {
    release();
    setError(null);
    setBusy(true);
    try {
      const job = ++nextJob.current;
      const worker = new Worker(new URL("../../../src/studio/navigation.worker.ts", import.meta.url), { type: "module" });
      return await new Promise<WorkerReply | null>((settle) => {
        const active: ActiveJob = { worker, settle };
        running.current = active;
        const receive = (reply: WorkerReply) => {
          if (running.current !== active || reply.job !== job) return;
          setBusy(false);
          if (reply.kind === "error") setError(reply.message);
          release(reply);
        };
        worker.onmessage = (event: MessageEvent<WorkerReply>) => receive(event.data);
        worker.onerror = () => receive({ job, kind: "error", message: "The browser planner stopped unexpectedly." });
        active.timer = setTimeout(() => receive({ job, kind: "error", message: "This run reached the browser time limit. Try reducing the scene complexity." }), 30_000);
        worker.postMessage({ job, kind, scene } satisfies WorkerRequest);
      });
    } catch {
      release();
      setBusy(false);
      setError("The browser could not start the navigation worker.");
      return null;
    }
  }, [release]);

  return { run, cancel, busy, error };
}
