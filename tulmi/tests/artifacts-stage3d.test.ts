/**
 * What a model is told about the 3D kit (src/artifacts/stage3d.ts): every name in it is one the kit really has (read from viewer/stage3d, which is where a page
 * gets it), it is there when a page is written, and a change to part of a page carries it only when that page is made with the kit.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.OPENAI_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.STT_PROVIDER = "groq";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { STAGE3D_GUIDE, guideFor, guideIfUsed } = await import("../src/artifacts/stage3d.js");
const { ARTIFACT_TOOLS } = await import("../src/artifacts/tools.js");
const { validateArtifact } = await import("../src/artifacts/validate.js");
const { rig, idOf } = await import("./artifacts-rig.js");

const kit = (file: string): string => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../viewer/stage3d", file), "utf8");
/** The text between two marks in the kit's source. */
const part = (source: string, from: string, to: string): string => {
  const a = source.indexOf(from);
  expect(a, from).toBeGreaterThan(-1);
  return source.slice(a, source.indexOf(to, a));
};
const line = (start: string): string => STAGE3D_GUIDE.split("\n").find((l) => l.startsWith(start))!;
/** The names in a list like "metal (gold, silver), carPaint, plastic": what is in brackets is not one of them. */
const listed = (text: string): string[] => {
  let flat = text;
  while (/[([{][^()[\]{}]*[)\]}]/.test(flat)) flat = flat.replace(/[([{][^()[\]{}]*[)\]}]/g, "");
  return flat.split(",").map((s) => /^\s*(\w+)/.exec(s)?.[1] ?? "").filter(Boolean);
};

const PAGE = `<!doctype html>
<html><body>
<h1>Shoe</h1>
<div id="s" style="height: 60vh"></div>
<script type="module">
import { createStage, materials, shapes, THREE } from "stage3d";
createStage("#s").add(new THREE.Mesh(shapes.box(1, 1, 1, .1), materials.leather()));
</script>
</body></html>`;
const PLAIN = `<!doctype html>\n<html><body>\n<h1>Shoe</h1>\n<p>One</p>\n</body></html>`;

describe("the guide", () => {
  it("names only what the kit has: exports, materials, shapes, options and what a stage can do", () => {
    const exported = kit("index.ts");
    for (const name of listed(/import \{ ([^}]+) \} from "stage3d"/.exec(STAGE3D_GUIDE)![1]!)) expect(exported, name).toMatch(new RegExp(`\\b${name}\\b`));

    const materials = [...part(kit("materials.ts"), "export const materials = {", "\n};").matchAll(/^ {2}(\w+): \(/gm)].map((m) => m[1]!);
    const told = listed(line("materials take").split(/no textures: /)[1]!);
    expect(told.length).toBeGreaterThan(15);
    expect([...told].sort()).toEqual([...materials].sort());

    const shapes = part(kit("shapes.ts"), "export const shapes = {", "\n};");
    for (const name of listed(line("shapes: ").slice(8))) expect(shapes, name).toMatch(new RegExp(`^ {2}${name}[(:]`, "m"));

    const options = part(kit("stage.ts"), "export interface StageOptions", "\n}");
    for (const name of listed(line("options: ").slice(9))) expect(options, name).toMatch(new RegExp(`^ {2}${name}\\?:`, "m"));

    const stage = part(kit("stage.ts"), "export interface Stage {", "\n}");
    for (const name of listed(line("stage: ").slice(7))) expect(stage, name).toMatch(new RegExp(`^ {2}(?:readonly )?${name}[(:]`, "m"));
  });

  it("names the lightings the kit has, and is short: it goes with every page", () => {
    const lights = [...part(kit("light.ts"), "LIGHTS", "\n};").matchAll(/^ {2}(\w+): \{/gm)].map((m) => m[1]!);
    expect(line("options: ")).toContain(`light ${lights.join("|")}`);
    expect(STAGE3D_GUIDE.length).toBeLessThan(2050);
  });
});

describe("where a model is told", () => {
  it("when it writes a page or a component, not when it writes a diagram, a drawing or text", () => {
    expect(guideFor("html")).toBe(STAGE3D_GUIDE);
    expect(guideFor("react")).toBe(STAGE3D_GUIDE);
    for (const t of ["svg", "mermaid", "markdown"] as const) expect(guideFor(t)).toBe("");
    expect(ARTIFACT_TOOLS.find((t) => t.name === "artifact_create")!.description).toContain(STAGE3D_GUIDE);
  });

  it("in the call that makes a page and the one that changes it by saying", async () => {
    const { service, model } = rig((s) => (s.purpose === "artifact.generate" ? PLAIN : "<edit><old>One</old><new>Two</new></edit>"));
    const made = await service.generate("u1", { request: "A page about a shoe", type: "html" });
    expect(model.sent.find((s) => s.purpose === "artifact.generate")!.user).toContain(STAGE3D_GUIDE);
    await service.editWhole("u1", made.artifact.id, "Say two");
    expect(model.sent.find((s) => s.purpose === "artifact.edit")!.user).toContain(STAGE3D_GUIDE);
  });

  it("with a change to one element or a fix, only when the page is made with the kit", async () => {
    expect(guideIfUsed("html", PLAIN)).toBe("");
    expect(guideIfUsed("html", PAGE)).toBe(STAGE3D_GUIDE);
    for (const [content, told] of [[PLAIN, false], [PAGE, true]] as const) {
      const { service, model } = rig((s) => (s.purpose === "artifact.element" ? "<h1>Boot</h1>" : "<cannot>no</cannot>"));
      const { artifact } = await service.create("u1", { type: "html", title: "Shoe", content });
      await service.editElement("u1", artifact.id, idOf(content, "<h1>"), "Say boot");
      expect(model.sent.at(-1)!.user.includes(STAGE3D_GUIDE), "element").toBe(told);
      await service.reportError("u1", artifact.id, 2, { kind: "runtime", message: "x is not defined", line: 3, col: 1 });
      expect(model.sent.at(-1)!.purpose).toBe("artifact.fix");
      expect(model.sent.at(-1)!.user.includes(STAGE3D_GUIDE), "fix").toBe(told);
    }
  });

  it("and a page made with it is accepted", () => {
    expect(validateArtifact({ type: "html", content: PAGE })).toMatchObject({ ok: true });
    expect(validateArtifact({ type: "react", content: `import { createStage } from "stage3d";\nexport default () => null;` })).toMatchObject({ ok: true });
  });
});
