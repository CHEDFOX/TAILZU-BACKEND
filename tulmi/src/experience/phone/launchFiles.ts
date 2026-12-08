/**
 * Where the launch's shared files are: the phone's launch looks live in `shared/` (the repo's, or TULMI_SHARED_DIR's), and
 * a look pushed since the deploy on the control volume. One place so the glasses look (launch.ts) and the face look
 * (launchFace.ts) find them the same way.
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** A file under `shared/`, wherever this server runs from (source, a bundle, the image); null when it is not there. */
export function sharedFile(...parts: string[]): string | null {
  let here = "";
  try { here = dirname(fileURLToPath(import.meta.url)); } catch { /* a bundle without a file address: no file */ }
  const candidates = [
    process.env.TULMI_SHARED_DIR && resolve(process.env.TULMI_SHARED_DIR, ...parts),
    here && resolve(here, "..", "..", "..", "..", "shared", ...parts),
    here && resolve(here, "..", "..", "..", "..", "..", "..", "shared", ...parts),
    resolve(process.cwd(), "..", "shared", ...parts),
    resolve(process.cwd(), "shared", ...parts),
  ].filter(Boolean) as string[];
  return candidates.find((p) => existsSync(p)) ?? null;
}
