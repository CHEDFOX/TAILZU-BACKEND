/**
 * THE SHOT LIST AS A SPREADSHEET (shotlist.csv): what a first assistant director, a producer or a colourist is handed beside the film.
 * RFC 4180: comma, double quotes where a cell needs them, CRLF between rows. A byte-order mark leads, because Excel only reads Hindi
 * correctly from a UTF-8 file that says it is one.
 *
 * A cell a spreadsheet would run as a formula (it starts with = + - or @) is given a leading apostrophe: what a person's words or a model's
 * could otherwise do on opening the file is not a thing a file we hand over may do. The three timecodes, and the file, are empty until
 * the film is filmed.
 */
import type { Film } from "../types.js";
import { START, tc, type Reel } from "./reel.js";

export const HEAD = [
  "Shot", "Size", "Angle", "Move", "Lens (mm)", "Seconds", "Place", "Cast", "What happens", "Acting", "Camera", "Light", "Lines", "Voice-over", "Sound",
  "Joins as", "File", "In", "Out", "On the timeline",
] as const;

/** One cell, safe to open in a spreadsheet and quoted where CSV needs it. */
export function cell(v: string | number): string {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const BOM = "﻿";

export function shotlistOf(f: Film, reel: Reel | null): string {
  const bible = f.script?.bible;
  const person = (k: string): string => bible?.characters.find((c) => c.key === k)?.name ?? k;
  const place = (k: string): string => bible?.places.find((p) => p.key === k)?.name ?? k;
  const rows = (f.script?.shots ?? []).map((c) => {
    const clip = reel?.clips.find((x) => x.n === c.n);
    return [
      c.n, c.size, c.angle, c.move, c.lens, c.seconds, place(c.place), c.cast.map(person).join(", "), c.action, c.performance, c.camera, c.light,
      c.lines.map((l) => `${person(l.who)}: ${l.text}`).join("\n"), c.vo ?? "", c.sound, c.link,
      clip?.file ?? "", clip ? tc(clip.in) : "", clip ? tc(clip.out) : "", clip ? tc(START + clip.at) : "",
    ];
  });
  return BOM + [HEAD as readonly (string | number)[], ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
