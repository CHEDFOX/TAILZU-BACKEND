import type { NLookPalette, NLookScheme } from "../../../shared/types/nlook.js";

/** The shape widgets.look has carried since the first widget release (widgets/defaults.ts). Only its colour half is rebuilt here. */
export interface LegacyLook {
  colors: { ground: string; pale: string; mark: string; accent: string; meta: string; line: string; surface: string };
  light: { ground: string; pale: string; mark: string; accent: string; meta: string; line: string; surface: string };
  alpha: { dim: number; rule: number };
}

const legacySide = (s: NLookScheme): LegacyLook["colors"] => ({
  ground: s.ground, pale: s.ink, mark: s.ink, accent: s.accent, meta: s.meta, line: s.line, surface: s.surface,
});

/**
 * The old widgets.look knob rebuilt from a palette (H4). The knob itself stays hand-written in defaults.ts, which must keep no
 * imports at all so the console can preview it; this is the CHECKED COPY, and a test deep-equals the two so drift fails the build.
 * The knob keeps its own shape: it never gains dim, outline or hollow.
 */
export function legacyLookOf(p: NLookPalette): LegacyLook {
  return { colors: legacySide(p.dark), light: legacySide(p.light), alpha: { dim: p.alpha?.dim ?? 0.64, rule: p.alpha?.rule ?? 0.15 } };
}
