/**
 * THE WORDS A BOT WRITES, READ INTO BLOCKS: the Markdown any model writes by itself, and no more of it than a document has.
 *
 *   blocks(text)   headings, paragraphs, bullets and numbers (by their indent), tables, quotes, code, a line across
 *   runs(text)     a line's bold, italic, code and links
 */
export interface Run { text: string; bold?: true; italic?: true; code?: true; link?: string }

export type Block =
  | { t: "heading"; level: 1 | 2 | 3; runs: Run[] }
  | { t: "text"; runs: Run[] }
  | { t: "quote"; runs: Run[] }
  | { t: "code"; lines: string[] }
  | { t: "item"; ordered: boolean; level: number; list: number; runs: Run[] }
  | { t: "table"; rows: Run[][][] }
  | { t: "rule" };

const INLINE = /\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|__(.+?)__|(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])|(?<!\w)_(?!\s)([^_\n]+?)(?<!\s)_(?!\w)|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g;

export function runs(line: string): Run[] {
  const out: Run[] = [];
  let at = 0;
  for (const m of line.matchAll(INLINE)) {
    if (m.index > at) out.push({ text: line.slice(at, m.index) });
    if (m[1] !== undefined) out.push({ text: m[1], bold: true, italic: true });
    else if (m[2] !== undefined || m[3] !== undefined) out.push(...runs((m[2] ?? m[3])!).map((r) => ({ ...r, bold: true as const })));
    else if (m[4] !== undefined || m[5] !== undefined) out.push({ text: (m[4] ?? m[5])!, italic: true });
    else if (m[6] !== undefined) out.push({ text: m[6], code: true });
    else out.push({ text: m[7]!, link: m[8]! });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });
  return out.filter((r) => r.text);
}

export const plain = (r: readonly Run[]): string => r.map((x) => x.text).join("");

const cellsOf = (line: string): string[] => line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
const DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;

export function blocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\t/g, "  ").split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  let list = 0;
  let inList = false;
  const end = (): void => { if (para.length) out.push({ t: "text", runs: runs(para.join(" ")) }); para = []; };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const item = /^(\s*)(?:([-*•])|(\d{1,3})[.)])\s+(.*)$/.exec(line);
    if (item && !DIVIDER.test(line)) {
      end();
      const ordered = item[3] !== undefined;
      const level = Math.min(2, Math.floor(item[1]!.length / 2));
      // A list that starts again at 1 is a new one: its numbers start over.
      if (!inList || (ordered && level === 0 && Number(item[3]) === 1)) list += 1;
      inList = true;
      out.push({ t: "item", ordered, level, list, runs: runs(item[4]!) });
      continue;
    }
    if (!line.trim()) { end(); continue; }
    inList = false;
    const fence = /^\s*```/.test(line);
    if (fence) {
      end();
      const code: string[] = [];
      for (i += 1; i < lines.length && !/^\s*```/.test(lines[i]!); i += 1) code.push(lines[i]!);
      out.push({ t: "code", lines: code });
      continue;
    }
    const h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (h) { end(); out.push({ t: "heading", level: Math.min(3, h[1]!.length) as 1 | 2 | 3, runs: runs(h[2]!) }); continue; }
    if (line.includes("|") && DIVIDER.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("-")) {
      end();
      const rows = [cellsOf(line)];
      for (i += 2; i < lines.length && lines[i]!.includes("|") && lines[i]!.trim(); i += 1) rows.push(cellsOf(lines[i]!));
      i -= 1;
      const wide = Math.max(...rows.map((r) => r.length));
      out.push({ t: "table", rows: rows.map((r) => Array.from({ length: wide }, (_x, k) => runs(r[k] ?? ""))) });
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { end(); out.push({ t: "rule" }); continue; }
    const q = /^\s*>\s?(.*)$/.exec(line);
    if (q) { end(); out.push({ t: "quote", runs: runs(q[1]!) }); continue; }
    para.push(line.trim());
    // Two spaces or a backslash at the end of a line keep it a line of its own: an address, a signature.
    if (/(?: {2}|\\)$/.test(line)) { para[para.length - 1] = para.at(-1)!.replace(/\\$/, ""); end(); }
  }
  end();
  return out;
}
