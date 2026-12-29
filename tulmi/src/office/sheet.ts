/**
 * AN EXCEL FILE FROM ROWS. Numbers are numbers, "2026-10-01" is a date, "₹1,200" is an amount and "12%" a share, so the person can sort and add
 * them; a formula is a formula, with its answer beside it (formula.ts). The first row is the heading: bold, and it stays while they scroll.
 */
import { colOf, lettersOf, safeFormula, worker, type Cell } from "./formula.js";
import { pack, relsXml, x } from "./package.js";

export interface Sheet { name: string; rows: Cell[][] }

const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";

/** The looks a cell may have, in the order of `cellXfs`. */
const FORMATS = ["General", "yyyy\\-mm\\-dd", "0.0%", '"₹"#,##0.00', '"$"#,##0.00', '"€"#,##0.00', '"£"#,##0.00', "#,##0.00"] as const;
const PLACES = FORMATS.length - 1;
const HEAD = FORMATS.length;
const WRAP = HEAD + 1;
const MONEY: Readonly<Record<string, number>> = { "₹": 3, "Rs": 3, "Rs.": 3, "INR": 3, "$": 4, "€": 5, "£": 6 };

/** What a written cell is, and how it is shown. A whole number written with a leading zero is a phone number or a code: it stays words. */
export function read(v: Cell): { v: Cell; s: number } {
  if (typeof v !== "string" || v.startsWith("=")) return { v, s: 0 };
  const t = v.trim();
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (date) {
    const at = Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]));
    // A 31st of February is not a date, only words.
    if (new Date(at).getUTCDate() === Number(date[3]) && new Date(at).getUTCMonth() === Number(date[2]) - 1 && at >= Date.UTC(1900, 2, 1)) return { v: at / 86_400_000 + 25_569, s: 1 };
  }
  const share = /^(-?\d+(?:\.\d+)?)\s?%$/.exec(t);
  if (share) return { v: Number((Number(share[1]) / 100).toPrecision(12)), s: 2 };
  const money = /^(-?)(₹|Rs\.?|INR|\$|€|£)\s?(-?\d[\d,]*(?:\.\d+)?)$/.exec(t);
  if (money) return { v: Number(`${money[1]}${money[3]!.replace(/,/g, "")}`), s: MONEY[money[2]!]! };
  if (/^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/.test(t)) return { v: Number(t), s: 0 };
  if (/^-?[1-9]\d{0,2}(?:,\d{2,3})+(?:\.\d+)?$/.test(t)) return { v: Number(t.replace(/,/g, "")), s: 0 };
  return { v, s: 0 };
}

const STYLES = `<styleSheet ${S}><numFmts count="${FORMATS.length - 1}">${FORMATS.slice(1).map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${x(f)}"/>`).join("")}</numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEDED"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${FORMATS.length + 2}">${
  FORMATS.map((_f, i) => `<xf numFmtId="${i ? 163 + i : 0}" fontId="0" fillId="0" borderId="0" xfId="0"${i ? ' applyNumberFormat="1"' : ""}/>`).join("")}<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** A sheet's name as Excel takes one: 31 characters, none of the ones it keeps for itself, and no two the same. */
function names(sheets: readonly Sheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((s, i) => {
    const base = s.name.replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || `Sheet${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base.slice(0, 27)} (${n})`;
    used.add(name.toLowerCase());
    return name;
  });
}

function sheetXml(sheet: Sheet): string {
  const cells = sheet.rows.map((r) => r.map(read));
  const wide = Math.max(1, ...cells.map((r) => r.length));
  const headed = cells.length > 1 && (cells[0] ?? []).every((c) => typeof c.v === "string" && !c.v.startsWith("="));
  const answer = worker((row, col) => cells[row]?.[col]?.v ?? null);
  // Amounts added up, or a price by a number, are an amount: a formula takes the look of what it is worked out from. One over another, or a test, is not.
  const look = (f: string, deep = 0): number => {
    if (/[/<>=]/.test(f.slice(1)) || deep > 8) return 0;
    for (const m of f.matchAll(/\$?([A-Za-z]{1,3})\$?(\d{1,7})(?![\d(])/g)) {
      const c = cells[Number(m[2]) - 1]?.[colOf(m[1]!)];
      const s = c ? c.s || (typeof c.v === "string" && c.v.startsWith("=") ? look(c.v, deep + 1) : 0) : 0;
      if (s >= MONEY["₹"]! && s < PLACES) return s;
    }
    return 0;
  };
  const cell = (c: { v: Cell; s: number }, row: number, col: number): string => {
    const at = `r="${lettersOf(col)}${row + 1}"`;
    if (c.v === null || c.v === "") return "";
    if (headed && row === 0) return `<c ${at} s="${HEAD}" t="inlineStr"><is><t xml:space="preserve">${x(String(c.v))}</t></is></c>`;
    if (typeof c.v === "string" && safeFormula(c.v)) {
      const v = answer(row, col), s = look(c.v) || (typeof v === "number" && Math.abs(v * 100 - Math.round(v * 100)) > 1e-6 ? PLACES : 0), style = s ? ` s="${s}"` : "";
      const f = `<f>${x(c.v.slice(1))}</f>`;
      if (typeof v === "number") return `<c ${at}${style}>${f}<v>${v}</v></c>`;
      if (typeof v === "boolean") return `<c ${at} t="b">${f}<v>${Number(v)}</v></c>`;
      return typeof v === "string" ? `<c ${at} t="str">${f}<v>${x(v)}</v></c>` : `<c ${at}${style}>${f}</c>`;
    }
    if (typeof c.v === "number") return Number.isFinite(c.v) ? `<c ${at}${c.s ? ` s="${c.s}"` : ""}><v>${c.v}</v></c>` : "";
    if (typeof c.v === "boolean") return `<c ${at} t="b"><v>${Number(c.v)}</v></c>`;
    return `<c ${at}${c.v.length > 40 || c.v.includes("\n") ? ` s="${WRAP}"` : ""} t="inlineStr"><is><t xml:space="preserve">${x(c.v)}</t></is></c>`;
  };
  const shown = (c: { v: Cell; s: number } | undefined, raw: Cell | undefined): number => (c?.v === null || c === undefined ? 0 : typeof c.v === "string" && c.v.startsWith("=") ? 14 : String(raw ?? "").length + (c.s >= MONEY["₹"]! ? 3 : 0));
  const cols = Array.from({ length: wide }, (_x, i) => {
    const most = Math.max(...cells.map((r, k) => shown(r[i], sheet.rows[k]?.[i])), 0);
    return `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(9, most + 3))}" customWidth="1"/>`;
  }).join("");
  const view = headed ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  return `<worksheet ${S}>${view}<cols>${cols}</cols><sheetData>${cells.map((r, i) => `<row r="${i + 1}">${r.map((c, k) => cell(c, i, k)).join("")}</row>`).join("")}</sheetData></worksheet>`;
}

export async function sheetFile(title: string, sheets: readonly Sheet[], at: Date): Promise<Buffer> {
  const called = names(sheets);
  return pack("xl/workbook.xml", [
    { path: "xl/workbook.xml", type: `${TYPE}.sheet.main+xml`, xml: `<workbook ${S} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${called.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { path: "xl/_rels/workbook.xml.rels", xml: relsXml([...called.map((_n, i) => ({ id: `rId${i + 1}`, type: "worksheet", target: `worksheets/sheet${i + 1}.xml` })), { id: `rId${called.length + 1}`, type: "styles", target: "styles.xml" }]) },
    { path: "xl/styles.xml", type: `${TYPE}.styles+xml`, xml: STYLES },
    ...sheets.map((s, i) => ({ path: `xl/worksheets/sheet${i + 1}.xml`, type: `${TYPE}.worksheet+xml`, xml: sheetXml(s) })),
  ], { title, at });
}
