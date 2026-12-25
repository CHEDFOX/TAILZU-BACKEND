/**
 * WHETHER /safety IS ON FOR THIS ACCOUNT (docs/code-safety.md). Asked only at the server's door, the routes and the screens' loads, and never
 * in a job: one switch, and a check that is already going always finishes.
 */
import { getConfig } from "../../config.js";

/**
 * `CODE_SAFETY`, off by default. `CODE_SAFETY_USERS`, while it has any name in it, is the stage before everyone: only those accounts.
 * Read as the other stages are (`drawn/draw.ts drawnOn`). Off when the settings cannot be read.
 */
export function safetyOn(userId?: string): boolean {
  try {
    const cfg = getConfig();
    if (cfg.CODE_SAFETY !== true) return false;
    const only = String(cfg.CODE_SAFETY_USERS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    return !only.length || (!!userId && only.includes(userId));
  } catch {
    return false;
  }
}
