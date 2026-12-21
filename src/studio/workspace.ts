import { createStore } from "zustand/vanilla";
import { z } from "zod";
import { sceneFile, sceneFileSchema } from "./contracts.ts";
import type { SceneFile, StudioScene } from "./contracts.ts";
import type { Plan } from "./plan.ts";
import type { Comparison } from "./navigation.worker.ts";
import { defaultScene } from "./presets.ts";

export const WORKSPACE_KEY = "aeropath.workspace.v1";
const savedScene = z.object({ name: z.string().trim().min(1).max(60), document: sceneFileSchema });
const workspaceSchema = z.strictObject({
  version: z.literal(1), current: sceneFileSchema, saved: z.array(savedScene).max(20),
});
type SavedScene = z.infer<typeof savedScene>;
const MAX_HISTORY = 60;

interface Workspace {
  current: SceneFile;
  past: SceneFile[];
  future: SceneFile[];
  saved: SavedScene[];
  revision: number;
  plan: Plan | null;
  comparison: Comparison | null;
  notice: string | null;
  hydrate: (raw: string | null) => void;
  commit: (document: SceneFile) => boolean;
  edit: (change: (scene: StudioScene) => StudioScene) => boolean;
  undo: () => void;
  redo: () => void;
  save: (name: string) => boolean;
  restore: (name: string) => void;
  forget: (name: string) => void;
  publish: (revision: number, plan: Plan) => void;
  acceptAi: (revision: number, plan: Plan) => boolean;
  publishComparison: (revision: number, comparison: Comparison) => void;
  notify: (message: string | null) => void;
}

const invalidate = (revision: number) => ({ revision: revision + 1, plan: null, comparison: null, notice: null });

export function createWorkspace(initialScene: StudioScene = defaultScene) {
  return createStore<Workspace>()((set, get) => ({
    current: sceneFileSchema.parse(sceneFile(initialScene)), saved: [], past: [], future: [],
    revision: 0, plan: null, comparison: null, notice: null,
    hydrate(raw) {
      if (!raw) return;
      try {
        const result = workspaceSchema.parse(JSON.parse(raw));
        set({ current: result.current, saved: result.saved, past: [], future: [], ...invalidate(get().revision) });
      } catch {
        set({ notice: "The saved workspace could not be restored. The default scene is available." });
      }
    },
    commit(document) {
      const parsed = sceneFileSchema.safeParse(document);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        set({ notice: issue.message });
        return false;
      }
      const { current, past, revision } = get();
      if (JSON.stringify(parsed.data) === JSON.stringify(current)) return true;
      set({ current: parsed.data, past: [...past, current].slice(-MAX_HISTORY), future: [], ...invalidate(revision) });
      return true;
    },
    edit(change) {
      const current = get().current;
      return get().commit({ ...current, scene: change(current.scene) });
    },
    undo() {
      const { past, current, future, revision } = get();
      const previous = past.at(-1);
      if (previous) set({ current: previous, past: past.slice(0, -1), future: [current, ...future], ...invalidate(revision) });
    },
    redo() {
      const { past, current, future, revision } = get();
      if (future.length) set({ current: future[0], past: [...past, current], future: future.slice(1), ...invalidate(revision) });
    },
    save(name) {
      const { current, saved } = get();
      const parsed = savedScene.safeParse({ name, document: current });
      if (!parsed.success) {
        set({ notice: "Enter a scene name of 1–60 characters." });
        return false;
      }
      const updated = saved.filter((entry) => entry.name !== parsed.data.name);
      if (updated.length >= 20) {
        set({ notice: "You can keep 20 named scenes. Remove one before saving another." });
        return false;
      }
      set({ saved: [...updated, parsed.data], notice: `Saved “${parsed.data.name}”.` });
      return true;
    },
    restore(name) {
      const entry = get().saved.find((item) => item.name === name);
      if (entry && get().commit(entry.document)) set({ notice: `Restored “${name}”.` });
    },
    forget(name) {
      set(({ saved }) => ({ saved: saved.filter((entry) => entry.name !== name), notice: `Removed saved scene “${name}”.` }));
    },
    publish(revision, plan) {
      if (get().revision === revision) set({ plan });
    },
    acceptAi(revision, plan) {
      const { current, past } = get();
      if (get().revision !== revision) return false;
      const parsed = sceneFileSchema.safeParse({ ...current, scene: plan.scene });
      if (!parsed.success) return false;
      if (JSON.stringify(current) === JSON.stringify(parsed.data)) {
        set({ plan });
      } else {
        set({ current: parsed.data, past: [...past, current].slice(-MAX_HISTORY), future: [],
          ...invalidate(revision), plan });
      }
      return true;
    },
    publishComparison(revision, comparison) {
      if (get().revision === revision) set({ comparison });
    },
    notify(notice) { set({ notice }); },
  }));
}
export type WorkspaceStore = ReturnType<typeof createWorkspace>;

export function persistWorkspace(current: SceneFile, saved: SavedScene[]) {
  return JSON.stringify({ version: 1, current, saved });
}

export function keepDemoWorkspace(current: SceneFile, existing: string | null) {
  const saved = existing === null ? [] : workspaceSchema.parse(JSON.parse(existing)).saved;
  return persistWorkspace(current, saved);
}
