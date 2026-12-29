/**
 * NONE OF THE REVIEWER'S WRONG FIXES CLOSES A FINDING (tests/safety-wrong-fixes.ts), whatever a reader says and wherever it points: alone, and in a project that knows its callers by
 * name, where more can be proved.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import { best, RIGHT_BUT_OPEN, WRONG_FIXES } from "./safety-wrong-fixes.js";
import { noNetwork } from "./no-network.js";

noNetwork();

/** Files from before the fix that say who asks, in each language. */
const NEAR = {
  "near/me.ts": "export const me = (req: any) => [req.user.id, req.user._id, req.user.uid, req.session.user.id];\n",
  "near/me.py": "from flask_login import current_user\n\ndef me():\n    return current_user.id\n",
  "near/me.php": "<?php\nfunction me(Request $request) { return [Auth::id(), auth()->id(), $request->user()->id]; }\n",
};

describe("a wrong fix nobody had shown us", () => {
  it("is one of two hundred", () => expect(WRONG_FIXES.length + RIGHT_BUT_OPEN.length).toBeGreaterThanOrEqual(209));
  it.each(WRONG_FIXES.map((c) => [`${c.cls}: ${c.name}`, c] as const))("does not close: %s", async (_name, c) => {
    expect(await best(c)).toBe("open");
    expect(await best(c, NEAR)).toBe("open");
  });
});

describe("a right one among them", () => {
  // Nobody has to take these for a bug: a limit, a seal and a token are never proved by code, for too much hangs on their numbers.
  it.each(RIGHT_BUT_OPEN.map((c) => [`${c.cls}: ${c.name}`, c] as const))("stays open: %s", async (_name, c) => expect(await best(c, NEAR)).toBe("open"));
});
