/**
 * THE MAP OF X0 BOT IS WHAT THE CODE DOES (src/insights/pipelines.ts, docs/insights.md).
 *
 * Every model call says what it is for (its purpose), and the team's dashboard puts what it cost and how it failed on the step that names
 * that purpose. A call whose purpose is on no step is invisible there, and a purpose nothing sends is a step that always reads as idle. Both
 * happened: six calls were on no step, one step named a call taken away months before, and a meeting's calls were counted as the keyboard's.
 * So the code is read here, and the two must agree.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AREAS } from "../src/insights/pipelines.js";
import { taskOf } from "../src/usage/tokens.js";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".ts") ? [path.join(dir, e.name)] : []);
const files = walk(SRC).filter((f) => !f.endsWith(path.join("insights", "pipelines.ts"))).map((f) => ({ rel: path.relative(SRC, f).replace(/\\/g, "/"), code: fs.readFileSync(f, "utf8") }));

const steps = AREAS.flatMap((a) => a.pipelines.flatMap((p) => p.steps.map((s) => ({ at: `${p.id}/${s.id}`, s }))));
const named = [...new Set(steps.flatMap((x) => x.s.purposes))];
const onTheMap = (p: string): boolean => named.some((n) => (n.endsWith(".*") ? p.startsWith(n.slice(0, -1)) : n === p));

/** The purposes calls are sent with, where the code writes one out beside the call: `purpose: "bot.run"`. */
const sent = files.flatMap((f) => [...f.code.matchAll(/\bpurpose: "([a-z0-9_.:]+)"/g)].map((m) => ({ purpose: m[1]!, rel: f.rel })))
  // A page fetched for a person asks no model: its "user" says who wanted the page (web/reader.ts).
  .filter((x) => x.purpose !== "user")
  // The web tools send their purposes on with "web_" in front (code/webTools.ts).
  .map((x) => (x.rel.startsWith("web/") ? { ...x, purpose: `web_${x.purpose}` } : x));

describe("the map of the pipelines", () => {
  it("has every call's purpose on a step", () => {
    expect(new Set(sent.map((x) => x.purpose)).size).toBeGreaterThan(80);
    expect([...new Set(sent.filter((x) => !onTheMap(x.purpose)).map((x) => `${x.purpose} (${x.rel})`))].sort()).toEqual([]);
  });

  it("names no purpose that nothing sends", () => {
    const all = files.map((f) => f.code).join("\n");
    // A family (".*") and a continued answer (".continue") are held by their stem; a purpose may be put together from its last word.
    const gone = named.filter((n) => {
      const stem = n.replace(/\.(?:\*|continue)$/, "");
      const family = stem.slice(0, Math.max(stem.lastIndexOf("."), stem.indexOf("_")) + 1);
      return ![`"${stem}"`, `\`${stem}.`, `"${stem}.`, ...(family ? [`\`${family}` + "${"] : [])].some((x) => all.includes(x));
    });
    expect(gone).toEqual([]);
  });

  it("counts a meeting's work as the meeting's, never the keyboard's", () => {
    for (const x of steps.filter((s) => s.at.startsWith("meetings."))) expect(x.s.purposes, x.at).not.toContain("keybot");
    for (const p of ["meet.answer", "meet.notes", "meet.brief", "rooms.answer"]) expect(taskOf(p).label, p).toBe("Meetings");
    expect(taskOf("keybot").label).toBe("Keylessbord");
  });

  it("reads as a short row: two to seven steps, and a step with no model has no slots", () => {
    for (const a of AREAS) for (const p of a.pipelines) {
      expect(p.steps.length, p.id).toBeGreaterThanOrEqual(2);
      expect(p.steps.length, p.id).toBeLessThanOrEqual(7);
      for (const s of p.steps) if (s.kind === "rules") expect(s.slots, `${p.id}/${s.id}`).toEqual([]);
    }
  });
});
