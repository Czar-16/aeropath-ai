import { randomUUID } from "node:crypto";
import { open, rename, unlink } from "node:fs/promises";
import { dirname, sep } from "node:path";

/** Publish only a complete file, on the same filesystem as its destination. */
export async function writeAtomic(path: string, contents: string) {
  const temp = dirname(path) + sep + `.navigation-${randomUUID()}.tmp`;
  const file = await open(temp, "wx", 0o600);
  try {
    try {
      await file.writeFile(contents);
    } finally {
      await file.close();
    }
    await rename(temp, path);
  } catch (error) {
    await unlink(temp);
    throw error;
  }
}
