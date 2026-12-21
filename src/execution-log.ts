import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, mkdirSync, openSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import type { AgentEvent } from "./agent.ts";

export interface TraceEvent { type: string }

/** One append per event. A log failure issues one diagnostic and never interrupts the navigation. */
export class ExecutionLog {
  private readonly runId = randomUUID();
  private fd?: number;
  private readonly diagnostic: (message: string) => void;

  constructor(path: string | undefined, diagnostic: (message: string) => void) {
    this.diagnostic = diagnostic;
    if (!path) return;
    try {
      mkdirSync(dirname(path), { recursive: true });
      this.fd = openSync(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT |
        constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
      const info = fstatSync(this.fd);
      if (!info.isFile() || info.nlink !== 1) throw new Error("Unsafe log destination.");
    } catch {
      this.close();
      diagnostic("Execution log could not be opened.");
    }
  }

  record<Event extends TraceEvent>({ type, ...details }: Event) {
    if (this.fd === undefined) return;
    try {
      const line = Buffer.from(JSON.stringify({ timestamp: new Date().toISOString(), type, run_id: this.runId, details }) + "\n");
      if (writeSync(this.fd, line) !== line.length) throw new Error("Incomplete log entry.");
    } catch {
      this.close();
      this.diagnostic("Execution log write failed.");
    }
  }

  agent(event: AgentEvent) {
    if (event.type === "provider_error") {
      // Diagnostics from injected providers can include arbitrary provider metadata.
      this.record({ type: event.type, turn: event.turn, issue: event.failure.issue, http_status: event.failure.httpStatus });
    } else if (event.type === "tool_retry") {
      this.record({ ...event, disposition: "permitted" });
    } else {
      this.record(event);
    }
  }

  close() {
    if (this.fd === undefined) return;
    try {
      closeSync(this.fd);
    } catch {
      this.diagnostic("Execution log close failed.");
    }
    this.fd = undefined;
  }
}
