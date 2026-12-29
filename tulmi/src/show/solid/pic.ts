/**
 * A THING IN 3D, STILL: one moment of it, from where it is first seen, as the dots every build draws (dots.ts DotPic).
 *
 * For an app with no live page, for every answer but the one that is live, and under a live one that did not load. The live page's own
 * first moment is this one: the same engine, the same place.
 */
import { createHash } from "node:crypto";
import type { DotPic } from "../dots.js";
import { solidEngine } from "./engine.js";
import { pack, type SolidSpec } from "./types.js";

/** The dots a still aims for: a picture is an SVG's circles, and a chat holds several. It may have a third more. */
const STILL_DOTS = 760;

/** A chat is drawn again and again, and what was drawn stays as it was: the last few, by the thing itself and its size. */
const KEPT = 60;
const kept = new Map<string, unknown>();
function once<T>(key: string, make: () => T): T {
  const had = kept.get(key);
  if (had !== undefined) { kept.delete(key); kept.set(key, had); return had as T; }
  const made = make();
  kept.set(key, made);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return made;
}
const keyOf = (spec: SolidSpec, w: number, h = 0): string => `${w}x${h}:${createHash("sha1").update(JSON.stringify(spec)).digest("base64")}`;

/** How tall a thing is drawn in a width: as tall as it is, within reason. */
export const solidHeight = (spec: SolidSpec, w: number): number => once(keyOf(spec, w), () => heightOf(spec, w));
/** The dots of its first moment. */
export const solidPic = (spec: SolidSpec, w: number, h: number, dots: number = STILL_DOTS): DotPic => once(`${dots}/${keyOf(spec, w, h)}`, () => picOf(spec, w, h, dots));

function heightOf(spec: SolidSpec, w: number): number {
  const e = solidEngine(pack(spec), 200, 200, 300), n = e.frame({ yaw: (spec.view[0] * Math.PI) / 180, pitch: (spec.view[1] * Math.PI) / 180, at: 0 });
  let x = 1, y = 1;
  for (let i = 0; i < n; i++) { x = Math.max(x, Math.abs(e.out[i * 5]! - 100)); y = Math.max(y, Math.abs(e.out[i * 5 + 1]! - 100)); }
  return Math.round(w * Math.min(1, Math.max(0.58, (y / x) * 0.94 + 0.04)));
}

function picOf(spec: SolidSpec, w: number, h: number, dots: number): DotPic {
  const thing = pack(spec), o = { yaw: (spec.view[0] * Math.PI) / 180, pitch: (spec.view[1] * Math.PI) / 180, at: 0 };
  const most = dots * 1.33;
  let e = solidEngine(thing, w, h, dots), n = e.frame(o);
  // A thing with a lot in sight for its surface is dotted wider, never cut short.
  for (let want = dots; n > most && want > 90;) { want *= Math.max(0.3, (most * 0.9) / n); e = solidEngine(thing, w, h, want); n = e.frame(o); }
  const d: number[] = [];
  const r1 = (v: number): number => Math.round(v * 10) / 10;
  // Its dots come in from the middle out: how far from it is their turn.
  // What is all fine edges (a box of gears) can still be over: then it is thinned evenly.
  const share = Math.min(1, most / n);
  for (let i = 0; i < n; i++) if (Math.floor((i + 1) * share) > Math.floor(i * share)) d.push(r1(e.out[i * 5]!), r1(e.out[i * 5 + 1]!), Math.max(0.6, r1(e.out[i * 5 + 2]!)), Math.round(e.out[i * 5 + 3]! * 20) / 20, Math.floor(e.out[i * 5 + 4]! * 7));
  return { w, h, d };
}
