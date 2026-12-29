/**
 * A WORD FILE FROM THE WORDS A BOT WROTE (marks.ts). Real headings, lists and tables, in Word's own styles, so the person can change all of
 * it by changing a style. A4, with the page's number at its foot.
 */
import { blocks, type Block, type Run } from "./marks.js";
import { pack, relsXml, x, type Rel } from "./package.js";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const FONTS = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Nirmala UI"/>';

const style = (id: string, name: string, p: string, r: string, based = "Normal"): string =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${id === "Normal" ? "" : `<w:basedOn w:val="${based}"/><w:next w:val="Normal"/>`}<w:qFormat/><w:pPr>${p}</w:pPr><w:rPr>${r}</w:rPr></w:style>`;
const heading = (n: number, size: number, before: number): string =>
  style(`Heading${n}`, `heading ${n}`, `<w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:b/><w:bCs/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`);

const STYLES = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>${FONTS}<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>${
  style("Normal", "Normal", "", "").replace('w:type="paragraph"', 'w:type="paragraph" w:default="1"')}${heading(1, 36, 240)}${heading(2, 28, 280)}${heading(3, 24, 220)}${
  style("Title", "Title", '<w:spacing w:after="240"/>', '<w:b/><w:bCs/><w:sz w:val="48"/><w:szCs w:val="48"/>')}${
  style("ListParagraph", "List Paragraph", '<w:spacing w:after="60"/><w:contextualSpacing/>', "")}${
  style("Quote", "Quote", '<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="BFBFBF"/></w:pBdr><w:ind w:left="360"/>', '<w:i/><w:iCs/><w:color w:val="595959"/>')}${
  style("Code", "Code", '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/><w:szCs w:val="19"/>')}<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style></w:styles>`;

const level = (n: number, fmt: string, text: string): string =>
  `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + n * 480}" w:hanging="360"/></w:pPr></w:lvl>`;

/** Every list of the document as a list of its own, so each numbered one starts at 1. */
function numbering(lists: ReadonlyMap<string, number>): string {
  const each = [...lists.entries()];
  return `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${["•", "◦", "▪"].map((c, i) => level(i, "bullet", c)).join("")}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${[["decimal", "%1."], ["lowerLetter", "%2."], ["lowerRoman", "%3."]].map(([f, t], i) => level(i, f!, t!)).join("")}</w:abstractNum>${
    each.map(([k, id]) => (k.startsWith("n")
      ? `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`
      : `<w:num w:numId="${id}"><w:abstractNumId w:val="0"/></w:num>`)).join("")}</w:numbering>`;
}

export async function wordFile(title: string, text: string, at: Date): Promise<Buffer> {
  const rels: Rel[] = [
    { id: "rId1", type: "styles", target: "styles.xml" }, { id: "rId2", type: "numbering", target: "numbering.xml" }, { id: "rId3", type: "footer", target: "footer1.xml" },
  ];
  const lists = new Map<string, number>();
  const run = (r: Run, bold = false): string => {
    const props = `${r.link ? '<w:rStyle w:val="Hyperlink"/>' : ""}${r.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ""}${r.bold || bold ? "<w:b/><w:bCs/>" : ""}${r.italic ? "<w:i/><w:iCs/>" : ""}`;
    const one = `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${x(r.text)}</w:t></w:r>`;
    if (!r.link) return one;
    const id = `rId${rels.length + 1}`;
    rels.push({ id, type: "hyperlink", target: r.link, external: true });
    return `<w:hyperlink r:id="${id}">${one}</w:hyperlink>`;
  };
  const p = (runs: readonly Run[], props = "", bold = false): string => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${runs.map((r) => run(r, bold)).join("")}</w:p>`;
  const table = (rows: Run[][][]): string => {
    const n = rows[0]!.length;
    // A4 less its margins, shared by the columns.
    const width = Math.floor(9_026 / n);
    const line = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="${width * n}" w:type="dxa"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(line).join("")}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(n)}</w:tblGrid>${
      rows.map((cells, i) => `<w:tr>${i === 0 ? "<w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>" : "<w:trPr><w:cantSplit/></w:trPr>"}${cells.map((c) =>
        `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${i === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="EDEDED"/>' : ""}</w:tcPr>${p(c, '<w:spacing w:before="50" w:after="50" w:line="240" w:lineRule="auto"/>', i === 0)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl><w:p><w:pPr><w:spacing w:after="60"/></w:pPr></w:p>`;
  };
  const one = (b: Block): string => {
    switch (b.t) {
      case "heading": return p(b.runs, `<w:pStyle w:val="Heading${b.level}"/>`);
      case "text": return p(b.runs);
      case "quote": return p(b.runs, '<w:pStyle w:val="Quote"/>');
      case "code": return `${b.lines.map((l) => p([{ text: l }], '<w:pStyle w:val="Code"/>')).join("")}<w:p/>`;
      case "rule": return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr></w:pPr></w:p>';
      case "table": return table(b.rows);
      case "item": {
        const key = b.ordered ? `n${b.list}` : "b";
        if (!lists.has(key)) lists.set(key, lists.size + 1);
        return p(b.runs, `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${b.level}"/><w:numId w:val="${lists.get(key)}"/></w:numPr>`);
      }
    }
  };
  const all = blocks(text);
  // Their own first heading is the document's title when it opens with one; otherwise it has none, as a letter has none.
  const body = all.map((b, i) => (i === 0 && b.t === "heading" && b.level === 1 ? p(b.runs, '<w:pStyle w:val="Title"/>') : one(b))).join("");
  const doc = `<w:document ${W}><w:body>${body || "<w:p/>"}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const field = (t: string) => `<w:r><w:rPr><w:color w:val="7F7F7F"/><w:sz w:val="18"/></w:rPr>${t}</w:r>`;
  const footer = `<w:ftr ${W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${field('<w:fldChar w:fldCharType="begin"/>')}${field('<w:instrText xml:space="preserve"> PAGE </w:instrText>')}${field('<w:fldChar w:fldCharType="separate"/>')}${field("<w:t>1</w:t>")}${field('<w:fldChar w:fldCharType="end"/>')}</w:p></w:ftr>`;
  return pack("word/document.xml", [
    { path: "word/document.xml", type: `${TYPE}.document.main+xml`, xml: doc },
    { path: "word/styles.xml", type: `${TYPE}.styles+xml`, xml: STYLES },
    { path: "word/numbering.xml", type: `${TYPE}.numbering+xml`, xml: numbering(lists) },
    { path: "word/footer1.xml", type: `${TYPE}.footer+xml`, xml: footer },
    { path: "word/_rels/document.xml.rels", xml: relsXml(rels) },
  ], { title, at });
}
