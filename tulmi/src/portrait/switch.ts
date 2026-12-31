/**
 * IS THE PORTRAIT ON HERE (PERSON_PORTRAIT, config.ts)? On its own, with no import but the config: the You pages and the prompts ask it, and
 * neither may pull the service in with it. Read as the Wall's is (wall/switch.ts), off unless it says "true". The person's own yes is
 * another switch (you/settings.ts privacy.portrait), and both are needed.
 */
import { getConfig } from "../config.js";

export function portraitOn(): boolean {
  try {
    return getConfig().PERSON_PORTRAIT === true;
  } catch {
    return process.env.PERSON_PORTRAIT?.toLowerCase() === "true";
  }
}
