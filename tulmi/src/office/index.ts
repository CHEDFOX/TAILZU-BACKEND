/**
 * WORD, EXCEL AND POWERPOINT FILES, MADE FROM WHAT A BOT WROTE (docs/office.md). No model and no other service: the same words are the same file.
 *
 *   readAsk(args)        what the make_file tool was given, checked: { ok, ask } or what is wrong with it, for the bot to put right
 *   makeOffice(ask, at)  the file: its bytes, its name, and its words, which are kept beside it so it can be asked about and changed later
 */
import type { Cell } from "./formula.js";
import { sheetFile, type Sheet } from "./sheet.js";
import { slidesFile, type Slide } from "./slides.js";
import { wordFile } from "./word.js";

export type OfficeAsk = { name: string } & (
  | { kind: "word"; text: string }
  | { kind: "excel"; sheets: Sheet[] }
  | { kind: "powerpoint"; slides: Slide[] }
);

export interface OfficeFile { data: Buffer; name: string; kind: "document" | "spreadsheet" | "presentation"; format: "docx" | "xlsx" | "pptx"; mime: string; text: string }

export const OFFICE_LIMITS = { name: 80, text: 60_000, sheets: 10, rows: 2_000, columns: 40, cell: 2_000, slides: 40, points: 12, point: 400 } as const;
const L = OFFICE_LIMITS;

const KIND = {
  word: { kind: "document", format: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  excel: { kind: "spreadsheet", format: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  powerpoint: { kind: "presentation", format: "pptx", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
} as const;

const str = (v: unknown, max: number): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").slice(0, max).trim();
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A name a phone and a computer both take: no folder in it, and no ending of its own. */
const nameOf = (v: unknown): string =>
  // eslint-disable-next-line no-control-regex
  str(v, 200).replace(/\.(?:docx?|xlsx?|pptx?)$/i, "").replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, L.name).trim() || "Untitled";

const cell = (v: unknown): Cell => (typeof v === "number" || typeof v === "boolean" ? v : typeof v === "string" ? v.slice(0, L.cell) : null);

export function readAsk(a: Record<string, unknown>): { ok: true; ask: OfficeAsk } | { ok: false; why: string } {
  const name = nameOf(a.name);
  if (a.kind === "word") {
    const text = str(a.text, L.text + 1);
    if (text.length < 2) return { ok: false, why: "A Word file needs its whole text in `text`." };
    return text.length > L.text ? { ok: false, why: `A Word file may hold ${L.text} characters at most.` } : { ok: true, ask: { kind: "word", name, text } };
  }
  if (a.kind === "excel") {
    const sheets = list(a.sheets).slice(0, L.sheets).flatMap((s, i): Sheet[] => {
      const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
      const rows = list(o.rows).slice(0, L.rows).filter(Array.isArray).map((r) => (r as unknown[]).slice(0, L.columns).map(cell));
      return rows.some((r) => r.some((c) => c !== null && c !== "")) ? [{ name: str(o.name, 60) || `Sheet${i + 1}`, rows }] : [];
    });
    return sheets.length ? { ok: true, ask: { kind: "excel", name, sheets } } : { ok: false, why: "An Excel file needs `sheets`, each with `rows`: a list of rows, the headings first." };
  }
  if (a.kind === "powerpoint") {
    const slides = list(a.slides).slice(0, L.slides).flatMap((s): Slide[] => {
      const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
      const points = list(o.points).slice(0, L.points).map((p) => str(p, L.point)).filter(Boolean);
      const table = list(o.table).slice(0, 16).filter(Array.isArray).map((r) => (r as unknown[]).slice(0, 8).map((c) => str(c, 200)));
      const text = str(o.text, 1_200), title = str(o.title, 160);
      return title || points.length || text || table.length ? [{ title, ...(points.length ? { points } : {}), ...(text ? { text } : {}), ...(table.length ? { table } : {}) }] : [];
    });
    return slides.length ? { ok: true, ask: { kind: "powerpoint", name, slides } } : { ok: false, why: "A PowerPoint file needs `slides`, each with a `title` and `points`." };
  }
  return { ok: false, why: "kind is word, excel or powerpoint." };
}

const row = (r: readonly unknown[]): string => `| ${r.map((c) => String(c ?? "").replace(/\s+/g, " ").replace(/\|/g, "\\|")).join(" | ")} |`;
const tableText = (rows: readonly (readonly unknown[])[]): string => [row(rows[0] ?? []), row((rows[0] ?? []).map(() => "---")), ...rows.slice(1).map(row)].join("\n");

/** The file's own words, as the bot wrote them: what "change the third slide" is answered from. */
function wordsOf(ask: OfficeAsk): string {
  if (ask.kind === "word") return ask.text;
  if (ask.kind === "excel") return ask.sheets.map((s) => `## ${s.name}\n\n${tableText(s.rows)}`).join("\n\n");
  return ask.slides.map((s, i) => [`## Slide ${i + 1}: ${s.title}`, s.text, s.points?.map((p) => `- ${p}`).join("\n"), s.table && tableText(s.table)].filter(Boolean).join("\n\n")).join("\n\n");
}

export async function makeOffice(ask: OfficeAsk, at: Date): Promise<OfficeFile> {
  const data = ask.kind === "word" ? await wordFile(ask.name, ask.text, at) : ask.kind === "excel" ? await sheetFile(ask.name, ask.sheets, at) : await slidesFile(ask.name, ask.slides, at);
  const k = KIND[ask.kind];
  return { data, name: `${ask.name}.${k.format}`, ...k, text: wordsOf(ask) };
}
