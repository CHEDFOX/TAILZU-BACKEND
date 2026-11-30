/**
 * IS THE WALL ON (WALL, config.ts)? On its own, with no import but the config, because the tab list is read by the kit and the
 * bootstrap, which must not pull the Wall's module in with it.
 *
 * Read on every call (the config is parsed once and cached), so a test can flip it with resetConfigForTests. A process whose
 * config can't be read (a script or a unit test with none set up) reads the variable itself, the way spacesOn does: off unless
 * it says "true".
 */
import { getConfig } from "../config.js";

export function wallOn(): boolean {
  try {
    return getConfig().WALL === true;
  } catch {
    const v = process.env.WALL;
    return v != null && v.toLowerCase() === "true";
  }
}
