/**
 * A POWERPOINT FILE FROM SLIDES: a title each, with points, words or a table under it. The first is the cover. Real titles and text boxes on
 * one plain master, so the person can put their own theme on it in one tap.
 */
import { runs, type Run } from "./marks.js";
import { pack, relsXml, x, type Part } from "./package.js";

export interface Slide { title: string; points?: string[]; text?: string; table?: string[][] }

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const TYPE = "application/vnd.openxmlformats-officedocument.presentationml";
/** A wide slide, in EMU (914,400 to the inch), and what stays clear at its sides. */
const W = 12_192_000, H = 6_858_000, SIDE = 762_000;

const INK = "1A1A1A", GREY = "595959";
const box = (px: number, y: number, w: number, h: number): string => `<a:xfrm><a:off x="${px}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const run = (r: Run, size: number, color: string, bold = false): string =>
  `<a:r><a:rPr lang="en-US" sz="${size}"${bold || r.bold ? ' b="1"' : ""}${r.italic ? ' i="1"' : ""} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="Calibri"/><a:cs typeface="Nirmala UI"/></a:rPr><a:t>${x(r.text)}</a:t></a:r>`;
const words = (s: string, size: number, color = INK, bold = false): string => runs(s).map((r) => run(r, size, color, bold)).join("");

const shape = (id: number, name: string, kind: string, xfrm: string, body: string, anchor = "t"): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${kind}/></p:nvPr></p:nvSpPr><p:spPr>${xfrm}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`;

const tree = (inside: string): string => `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${inside}</p:spTree></p:cSld>`;

/** The size a slide's words are set at: as large as they can be and still all be on it. */
export function sizeFor(lines: readonly string[], tall = 26, across = 56): number {
  for (const [size, k] of [[2800, 1], [2400, 1.17], [2000, 1.4], [1800, 1.55], [1600, 1.75], [1400, 2]] as const) {
    const rows = lines.reduce((n, l) => n + Math.max(1, Math.ceil(l.length / (across * k))) + 0.35, 0);
    if (rows * (size / 100) * 1.2 <= tall * 14) return size;
  }
  return 1200;
}

function table(rows: readonly string[][], y: number): string {
  const n = Math.max(...rows.map((r) => r.length));
  const width = Math.floor((W - 2 * SIDE) / n);
  const size = rows.length > 12 ? 1100 : rows.length > 8 || n > 5 ? 1300 : 1600;
  const tall = Math.min(560_000, Math.floor((H - y - 500_000) / rows.length));
  const side = (s: string) => `<a:${s} w="6350"><a:solidFill><a:srgbClr val="BFBFBF"/></a:solidFill></a:${s}>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="Table"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${SIDE}" y="${y}"/><a:ext cx="${width * n}" cy="${tall * rows.length}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${`<a:gridCol w="${width}"/>`.repeat(n)}</a:tblGrid>${
    rows.map((r, i) => `<a:tr h="${tall}">${Array.from({ length: n }, (_x, k) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${words(r[k] ?? "", size, INK, i === 0)}<a:endParaRPr lang="en-US" sz="${size}"/></a:p></a:txBody><a:tcPr anchor="ctr">${["lnL", "lnR", "lnT", "lnB"].map(side).join("")}${i === 0 ? '<a:solidFill><a:srgbClr val="EDEDED"/></a:solidFill>' : "<a:noFill/>"}</a:tcPr></a:tc>`).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

function slideXml(s: Slide, cover: boolean): string {
  const lines = [...(s.text?.trim() ? s.text.trim().split(/\n+/) : []), ...(s.points ?? [])].map((l) => l.trim()).filter(Boolean);
  if (cover) {
    const under = lines.join("\n").split("\n").map((l) => `<a:p><a:pPr marL="0" indent="0"><a:buNone/></a:pPr>${words(l, 2200, GREY)}</a:p>`).join("");
    return `<p:sld ${NS}>${tree(`${shape(2, "Title", 'type="ctrTitle"', box(SIDE, 2_050_000, W - 2 * SIDE, 1_500_000), `<a:p>${words(s.title, s.title.length > 45 ? 4000 : 5000, INK, true)}</a:p>`, "b")}${lines.length ? shape(3, "Subtitle", 'type="subTitle" idx="1"', box(SIDE, 3_750_000, W - 2 * SIDE, 1_400_000), under) : ""}`)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  }
  const title = shape(2, "Title", 'type="title"', box(SIDE, 480_000, W - 2 * SIDE, 900_000), `<a:p>${words(s.title, s.title.length > 60 ? 2800 : 3400, INK, true)}</a:p>`, "b");
  const top = 1_700_000;
  const rows = s.table?.length ? s.table : null;
  const room = rows ? 900_000 : H - top - 500_000;
  const size = rows ? 1800 : sizeFor(lines);
  const points = new Set((s.points ?? []).map((p) => p.trim()));
  const body = lines.map((l) => {
    const sub = /^[-*•]\s+/.test(l) && points.has(l);
    const t = l.replace(/^[-*•]\s+/, "");
    if (!points.has(l)) return `<a:p><a:pPr marL="0" indent="0"><a:spcAft><a:spcPts val="900"/></a:spcAft><a:buNone/></a:pPr>${words(t, size)}</a:p>`;
    const left = sub ? 800_000 : 342_900;
    return `<a:p><a:pPr marL="${left}" indent="-342900"><a:spcAft><a:spcPts val="${sub ? 400 : 900}"/></a:spcAft><a:buFont typeface="Arial"/><a:buChar char="${sub ? "–" : "•"}"/></a:pPr>${words(t, sub ? Math.max(1200, size - 200) : size)}</a:p>`;
  }).join("");
  const text = lines.length ? shape(4, "Content", 'idx="1"', box(SIDE, top, W - 2 * SIDE, room), body) : "";
  return `<p:sld ${NS}>${tree(`${title}${text}${rows ? table(rows, lines.length ? top + 1_000_000 : top) : ""}`)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

const accents = ["1A1A1A", "595959", "7F7F7F", "A6A6A6", "BFBFBF", "D9D9D9"];
const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const line = `<a:ln w="6350">${fill}</a:ln>`;
const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
const THEME = `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Plain"><a:themeElements><a:clrScheme name="Plain"><a:dk1><a:srgbClr val="${INK}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="404040"/></a:dk2><a:lt2><a:srgbClr val="F2F2F2"/></a:lt2>${accents.map((c, i) => `<a:accent${i + 1}><a:srgbClr val="${c}"/></a:accent${i + 1}>`).join("")}<a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Plain"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface="Nirmala UI"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface="Nirmala UI"/></a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

const empty = "<a:p><a:endParaRPr lang=\"en-US\"/></a:p>";
const LAYOUTS: ReadonlyArray<{ type: string; name: string; inside: string }> = [
  { type: "title", name: "Title Slide", inside: shape(2, "Title", 'type="ctrTitle"', box(SIDE, 2_050_000, W - 2 * SIDE, 1_500_000), empty, "b") + shape(3, "Subtitle", 'type="subTitle" idx="1"', box(SIDE, 3_750_000, W - 2 * SIDE, 1_400_000), empty) },
  { type: "obj", name: "Title and Content", inside: shape(2, "Title", 'type="title"', box(SIDE, 480_000, W - 2 * SIDE, 900_000), empty, "b") + shape(3, "Content", 'idx="1"', box(SIDE, 1_700_000, W - 2 * SIDE, H - 2_200_000), empty) },
];
const layoutXml = (l: (typeof LAYOUTS)[number]): string => `<p:sldLayout ${NS} type="${l.type}" preserve="1">${tree(l.inside).replace("<p:cSld>", `<p:cSld name="${l.name}">`)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
const levels = (size: number, bullet: boolean): string => Array.from({ length: 9 }, (_x, i) =>
  `<a:lvl${i + 1}pPr marL="${bullet ? 342_900 * (i + 1) : 0}" indent="${bullet ? -342_900 : 0}">${bullet ? '<a:buFont typeface="Arial"/><a:buChar char="•"/>' : "<a:buNone/>"}<a:defRPr sz="${Math.max(1400, size - i * 200)}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${i + 1}pPr>`).join("");
const MASTER = `<p:sldMaster ${NS}>${tree(shape(2, "Title", 'type="title"', box(SIDE, 480_000, W - 2 * SIDE, 900_000), empty, "b") + shape(3, "Text", 'type="body" idx="1"', box(SIDE, 1_700_000, W - 2 * SIDE, H - 2_200_000), empty)).replace("<p:cSld>", '<p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>')}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${LAYOUTS.map((_l, i) => `<p:sldLayoutId id="${2_147_483_649 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldLayoutIdLst><p:txStyles><p:titleStyle>${levels(3400, false)}</p:titleStyle><p:bodyStyle>${levels(2400, true)}</p:bodyStyle><p:otherStyle>${levels(1800, false)}</p:otherStyle></p:txStyles></p:sldMaster>`;

export async function slidesFile(title: string, slides: readonly Slide[], at: Date): Promise<Buffer> {
  // The first is the cover when it is one: a title, and at most a line or two under it.
  const cover = (s: Slide, i: number): boolean => i === 0 && slides.length > 1 && !s.table?.length && (s.points?.length ?? 0) <= 2 && (s.text ?? "").length <= 160;
  const parts: Part[] = [
    { path: "ppt/presentation.xml", type: `${TYPE}.presentation.main+xml`, xml: `<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_s, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="${H}" cy="9144000"/></p:presentation>` },
    { path: "ppt/_rels/presentation.xml.rels", xml: relsXml([{ id: "rId1", type: "slideMaster", target: "slideMasters/slideMaster1.xml" }, { id: "rId2", type: "theme", target: "theme/theme1.xml" }, ...slides.map((_s, i) => ({ id: `rId${i + 3}`, type: "slide", target: `slides/slide${i + 1}.xml` }))]) },
    { path: "ppt/theme/theme1.xml", type: "application/vnd.openxmlformats-officedocument.theme+xml", xml: THEME },
    { path: "ppt/slideMasters/slideMaster1.xml", type: `${TYPE}.slideMaster+xml`, xml: MASTER },
    { path: "ppt/slideMasters/_rels/slideMaster1.xml.rels", xml: relsXml([...LAYOUTS.map((_l, i) => ({ id: `rId${i + 1}`, type: "slideLayout", target: `../slideLayouts/slideLayout${i + 1}.xml` })), { id: `rId${LAYOUTS.length + 1}`, type: "theme", target: "../theme/theme1.xml" }]) },
    ...LAYOUTS.flatMap((l, i) => [
      { path: `ppt/slideLayouts/slideLayout${i + 1}.xml`, type: `${TYPE}.slideLayout+xml`, xml: layoutXml(l) },
      { path: `ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`, xml: relsXml([{ id: "rId1", type: "slideMaster", target: "../slideMasters/slideMaster1.xml" }]) },
    ]),
    ...slides.flatMap((s, i) => [
      { path: `ppt/slides/slide${i + 1}.xml`, type: `${TYPE}.slide+xml`, xml: slideXml(s, cover(s, i)) },
      { path: `ppt/slides/_rels/slide${i + 1}.xml.rels`, xml: relsXml([{ id: "rId1", type: "slideLayout", target: `../slideLayouts/slideLayout${cover(s, i) ? 1 : 2}.xml` }]) },
    ]),
  ];
  return pack("ppt/presentation.xml", parts, { title, at });
}
