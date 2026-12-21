import { lstat, readlink, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../", import.meta.url));
const protectedRoots = ["fixtures", "src", "ARCHITECTURE.md"].map((name) => join(project, name));

function within(path: string, root: string) {
  return path === root || path.startsWith(root + sep);
}

// Resolve existing ancestors as well as dangling links. Two destinations can
// already alias one another before either regular file exists.
async function canonical(path: string, depth = 0): Promise<string> {
  if (depth > 64) throw new Error("Unresolvable path.");
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const link = await lstat(path).catch((cause: NodeJS.ErrnoException) => {
      if (cause.code !== "ENOENT") throw cause;
    });
    if (link?.isSymbolicLink()) {
      const target = await readlink(path);
      return canonical(isAbsolute(target) ? target : dirname(path) + sep + target, depth + 1);
    }
    return join(await canonical(dirname(path), depth + 1), basename(path));
  }
}

type Role = "scene" | "out" | "session" | "log" | "lock";
interface Entry { role: Role; path: string; target: string; blocked: boolean; unresolved?: boolean }

async function inspect(role: Role, path: string): Promise<Entry> {
  // Keep ".." for realpath: it can follow a symlinked directory. resolve() alone
  // would compare a different file from the one the operating system opens.
  const absolute = isAbsolute(path) ? path : process.cwd() + sep + path;
  const directoryOperand = path.endsWith(sep) || [".", ".."].includes(basename(path));
  path = resolve(path);
  try {
    const target = await canonical(absolute);
    const info = await lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    // Appending through a hard link would modify the other name in place.
    const blocked = role !== "scene" && (directoryOperand || protectedRoots.some((root) => within(path, root) || within(target, root))
      || Boolean(info?.isFile() && info.nlink > 1) || Boolean(role === "out" && info && !info.isFile() && !info.isDirectory()));
    return { role, path, target, blocked };
  } catch {
    return { role, path, target: path, blocked: protectedRoots.some((root) => within(path, root)), unresolved: true };
  }
}

export async function checkPaths(out: string, scenes: string[], sessions: string[], logs: string[]) {
  const entries = await Promise.all([
    inspect("out", out), ...scenes.map((path) => inspect("scene", path)),
    ...sessions.map((path) => inspect("session", path)), ...logs.map((path) => inspect("log", path)),
  ]);
  for (const session of entries.filter((e) => e.role === "session")) {
    entries.push(await inspect("lock", session.target + ".lock"));
  }
  for (let i = 0; i < entries.length; i++) {
    const a = entries[i];
    for (const b of entries.slice(i + 1)) {
      if (a.role === b.role) continue;
      if ([a.path, a.target].some((p) => [b.path, b.target].some((q) => within(p, q) || within(q, p)))) {
        a.blocked = b.blocked = true;
      }
    }
  }
  const writable = (role: Role) => entries.filter((e) => e.role === role).every((e) => !e.blocked);
  return { out: writable("out") && !entries[0].unresolved, log: writable("log"),
    session: writable("session") && writable("lock") && !entries.some((e) => (e.role === "session" || e.role === "lock") && e.unresolved),
    logUnavailable: entries.some((e) => e.role === "log" && e.unresolved),
    outputPath: entries[0].target, logPath: entries.find((e) => e.role === "log")?.target };
}
