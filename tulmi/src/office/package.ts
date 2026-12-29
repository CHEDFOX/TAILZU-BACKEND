/**
 * WHAT A WORD, EXCEL OR POWERPOINT FILE IS: XML PARTS IN A ZIP (docs/office.md).
 *
 *   pack(parts, about)   the file's bytes: the parts given, with the list of their types, the way in, and the title every program shows
 *   x(text)              words made safe inside XML: the characters XML has no way to hold are taken out, the rest escaped
 */
import { zipStream } from "../cinema/handoff/zip.js";

export interface Part { path: string; type?: string; xml: string }
export interface Rel { id: string; type: string; target: string; external?: boolean }

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CORE = "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties";

/** Characters XML 1.0 cannot carry at all, a lone half of an emoji among them: one of them and the file does not open. */
// eslint-disable-next-line no-control-regex
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export const x = (s: string): string =>
  s.replace(NOT_XML, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export const relsXml = (rels: readonly Rel[]): string =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map((r) =>
    `<Relationship Id="${r.id}" Type="${r.type.startsWith("http") ? r.type : `${REL}/${r.type}`}" Target="${x(r.target)}"${r.external ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;

export async function pack(main: string, parts: readonly Part[], about: { title: string; at: Date }): Promise<Buffer> {
  const at = about.at.toISOString().replace(/\.\d+Z$/, "Z");
  const all: Part[] = [
    { path: "[Content_Types].xml", xml: `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${
      [...parts, { path: "docProps/core.xml", type: "application/vnd.openxmlformats-package.core-properties+xml", xml: "" }]
        .filter((p) => p.type).map((p) => `<Override PartName="/${p.path}" ContentType="${p.type}"/>`).join("")}</Types>` },
    { path: "_rels/.rels", xml: relsXml([{ id: "rId1", type: "officeDocument", target: main }, { id: "rId2", type: CORE, target: "docProps/core.xml" }]) },
    { path: "docProps/core.xml", xml: `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(about.title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${at}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${at}</dcterms:modified></cp:coreProperties>` },
    ...parts,
  ];
  async function* entries() { for (const p of all) yield { name: p.path, bytes: Buffer.from(HEAD + p.xml, "utf8") }; }
  const out: Buffer[] = [];
  for await (const b of zipStream(entries(), { at: about.at })) out.push(b);
  return Buffer.concat(out);
}
