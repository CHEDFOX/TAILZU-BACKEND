/**
 * WORD, EXCEL AND POWERPOINT FILES (src/office, docs/office.md).
 *
 * What these hold down:
 *   - every part of every file is well-formed XML, whatever the words in it hold, and names only parts that are there
 *   - numbers, dates, money and shares are what they say; a formula has its answer beside it, and one that reaches out of the sheet is only words
 *   - the tool: what is missing is said, the file is kept with the person's own, and its link opens that file, for a week, and nothing else
 *   - a bot is given room to write one only when that is what they are after, and a made bot or an API caller has no such tool
 *   - the next message about it has the file's own words in front of it
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });

const { ALICE, rig, toolCall } = await import("./bots-rig.js");
const { makeOffice, readAsk, OFFICE_LIMITS } = await import("../src/office/index.js");
const { blocks, plain, runs } = await import("../src/office/marks.js");
const { safeFormula, worker } = await import("../src/office/formula.js");
const { read } = await import("../src/office/sheet.js");
const { FILE_TOKENS, officePort, wantsFile } = await import("../src/office/tool.js");
const { freshLink, madeFileUrl, madeIdOf, verifyFilePicture, verifyMadeFile } = await import("../src/media/link.js");
const { MediaService } = await import("../src/media/service.js");
const { MemoryMediaStore } = await import("../src/media/store.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");
const { filesMeant, openFor } = await import("../src/front/open.js");
const { AttachmentRegistry } = await import("../src/front/attachments.js");
const { registerMedia } = await import("../src/media/attach.js");
type Cell = import("../src/office/formula.js").Cell;

const AT = new Date("2026-10-01T10:00:00Z");

/** The parts of a stored zip, by name. */
function unzip(b: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  for (let at = b.indexOf("PK\u0001\u0002", 0, "latin1"); at >= 0 && b.readUInt32LE(at) === 0x02014b50;) {
    const size = b.readUInt32LE(at + 24), n = b.readUInt16LE(at + 28), more = b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32), head = b.readUInt32LE(at + 42);
    const from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28);
    out.set(b.toString("utf8", at + 46, at + 46 + n), b.toString("utf8", from, from + size));
    at += 46 + n + more;
  }
  return out;
}

/** What stops a file of XML from opening: a tag left open or closed by another, a bare & or <, an attribute twice, a character XML has no room for. */
function wrongIn(xml: string): string[] {
  const wrong: string[] = [], open: string[] = [];
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(xml) || xml.includes("\ufffd")) wrong.push("a character");
  const body = xml.replace(/^<\?xml [^>]*\?>\s*/, "");
  const rest = body.replace(/<(\/?)([\w:]+)((?:\s+[\w:]+="[^"<]*")*)\s*(\/?)>/g, (_m, close: string, name: string, attrs: string, self: string) => {
    const names = [...attrs.matchAll(/([\w:]+)="/g)].map((x) => x[1]);
    if (new Set(names).size !== names.length) wrong.push(`${name}: an attribute twice`);
    if (close) { if (open.pop() !== name) wrong.push(`</${name}>`); } else if (!self) open.push(name);
    return "";
  });
  if (/[<]|\]\]>/.test(rest)) wrong.push("a bare <");
  if (/&(?!(?:amp|lt|gt|quot|apos);)/.test(body)) wrong.push("a bare &");
  return [...wrong, ...open.map((n) => `${n} left open`)];
}

async function made(args: Record<string, unknown>) {
  const r = readAsk(args);
  if (!r.ok) throw new Error(r.why);
  const f = await makeOffice(r.ask, AT);
  const parts = unzip(f.data);
  for (const [name, xml] of parts) {
    const wrong = wrongIn(xml);
    expect([name, wrong]).toEqual([name, []]);
  }
  // Every part a list of links names is there, and every part has a type.
  for (const [name, xml] of parts) {
    if (!name.endsWith(".rels")) continue;
    const from = name.replace(/_rels\/[^/]*$/, "");
    for (const m of xml.matchAll(/Target="([^"]+)"( TargetMode="External")?/g)) {
      if (!m[2]) expect(parts.has(new URL(m[1]!, `http://x/${from}`).pathname.slice(1)), `${name} -> ${m[1]}`).toBe(true);
    }
  }
  for (const m of parts.get("[Content_Types].xml")!.matchAll(/PartName="\/([^"]+)"/g)) expect(parts.has(m[1]!), m[1]).toBe(true);
  return { f, parts };
}

const NASTY = "Asha & Dev <b>\"it's\"</b> ]]> \u0000\u0007 \ud83d \ufffe हिन्दी 😀";

describe("the files", () => {
  it("Word: headings, lists that start again, tables, links, and words XML would choke on", async () => {
    const { f, parts } = await made({ kind: "word", name: "Rent.docx", text: `# ${NASTY}\n\nWith **bold _and_ more**, \`code\` and [a link](https://x.test/?a=1&b=2).\n\n1. one\n2. two\n   - under\n\nBetween.\n\n1. again\n\n| A | B |\n|---|---|\n| 1 \\| 2 | ${NASTY} |\n| only one |\n\n> said\n\n\`\`\`\nx < y\n\`\`\`` });
    expect([f.name, f.format, f.kind]).toEqual(["Rent.docx", "docx", "document"]);
    const doc = parts.get("word/document.xml")!;
    expect(doc).toContain("हिन्दी 😀");
    expect(doc).toContain('<w:pStyle w:val="Title"/>');
    expect(doc.match(/<w:numId w:val="(\d+)"/g)!.map((m) => m.match(/\d+/)![0])).toEqual(["1", "1", "2", "3"]);
    expect(doc.match(/<w:tc>/g)).toHaveLength(6);
    expect(parts.get("word/_rels/document.xml.rels")).toContain('Target="https://x.test/?a=1&amp;b=2" TargetMode="External"');
    expect(doc).toContain("x &lt; y");
  });

  it("Excel: numbers, dates, money and shares are what they say, a code stays words, a formula has its answer and the look of what it adds", async () => {
    expect([read("2026-10-01"), read("₹1,20,000"), read("12%"), read("-3.5"), read("1,200"), read("$4.5")]).toEqual([{ v: 46296, s: 1 }, { v: 120000, s: 3 }, { v: 0.12, s: 2 }, { v: -3.5, s: 0 }, { v: 1200, s: 0 }, { v: 4.5, s: 4 }]);
    for (const words of ["09812345678", "2026-13-40", "12-3", "1.2.3", "Room 4"]) expect(read(words)).toEqual({ v: words, s: 0 });
    const { parts } = await made({ kind: "excel", name: "Trip", sheets: [{ name: "Trip/1", rows: [["Item", "Price", "No.", "Total"], [NASTY, "₹100", 3, "=B2*C2"], ["b", "₹50", 2, "=B3*C3"], ["Total", null, null, "=SUM(D2:D3)"]] }, { name: "trip 1", rows: [["only"]] }] });
    const sheet = parts.get("xl/worksheets/sheet1.xml")!;
    expect(sheet).toContain('<c r="D4" s="3"><f>SUM(D2:D3)</f><v>400</v></c>');
    expect(sheet).toContain('state="frozen"');
    expect([...parts.get("xl/workbook.xml")!.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1])).toEqual(["Trip 1", "trip 1 (2)"]);
  });

  it("PowerPoint: a cover, then slides whose words get smaller as there are more of them", async () => {
    const { parts } = await made({ kind: "powerpoint", name: "Plan", slides: [{ title: "Plan", text: "October" }, { title: NASTY, points: ["One **bold** thing", "- under it"] }, { title: "Many", points: Array.from({ length: 12 }, () => "A long point that says something the room should remember about the launch and what follows it") }, { title: "Costs", table: [["Month", "Cost"], ["Oct"]] }] });
    const size = (n: number) => Math.max(...[...parts.get(`ppt/slides/slide${n}.xml`)!.split('name="Content"')[1]!.matchAll(/sz="(\d+)"/g)].map((m) => Number(m[1])));
    expect(parts.get("ppt/slides/slide1.xml")).toContain('type="ctrTitle"');
    expect(size(2)).toBe(2800);
    expect(size(3)).toBeLessThanOrEqual(1600);
    expect(parts.get("ppt/slides/slide4.xml")!.match(/<a:tc>/g)).toHaveLength(4);
  });

  it("the same words are the same file, and what is missing or too much is said", async () => {
    const ask = { kind: "word", name: "../../etc/a:b?.docx", text: "Hello there" };
    expect((await made(ask)).f.data.equals((await made(ask)).f.data)).toBe(true);
    expect((await made(ask)).f.name).toBe("etc a b.docx");
    for (const bad of [{ kind: "word" }, { kind: "excel", sheets: [{ name: "x", rows: [[]] }] }, { kind: "powerpoint", slides: [] }, { kind: "pdf" }, { kind: "word", text: "x".repeat(OFFICE_LIMITS.text + 1) }]) expect(readAsk(bad)).toMatchObject({ ok: false, why: expect.stringMatching(/\w{4}/) });
  });
});

describe("the words", () => {
  it("are read as a person wrote them: a star or an underscore that is not a mark stays", () => {
    expect(runs("2 * 3 * 4 and snake_case_name")).toEqual([{ text: "2 * 3 * 4 and snake_case_name" }]);
    expect(runs("[x](javascript:alert(1))")).toEqual([{ text: "[x](javascript:alert(1))" }]);
    expect(blocks("a\nb\n\n**c**  \nd").map((b) => (b.t === "text" ? plain(b.runs) : b.t))).toEqual(["a b", "c", "d"]);
  });
});

describe("a formula", () => {
  const of = (rows: Cell[][]) => { const at = worker((r, c) => rows[r]?.[c] ?? null); return (r: number, c: number) => at(r, c); };

  it("is worked out as Excel would, and left without an answer when it is not understood, never with a wrong one", () => {
    const v = (f: string) => of([[10, 4, "x", null, f]])(0, 4);
    const cases: Array<[string, Cell]> = [
      ["=A1+B1*2", 18], ["=(A1+B1)*2", 28], ["=-2^2", 4], ["=2^3^2", 64], ["=A1/B1", 2.5], ["=A1*10%", 1], ["=SUM(A1:D1)", 14], ["=AVERAGE(A1:D1)", 7], ["=COUNTA(A1:D1)", 3], ["=ROUND(2.5,0)", 3], ["=ROUND(-2.5,0)", -3],
      ["=IF(A1>5,\"big\",\"small\")", "big"], ["=IF(B1=4,A1/B1,1/0)", 2.5], ["=IFERROR(A1/0,0)", 0], ["=C1&\"-\"&A1", "x-10"], ["=$A$1+1", 11],
      ["=A1/0", null], ["=C1+1", null], ["=VLOOKUP(A1,A1:B1,2)", null], ["=Sheet2!A1", null], ["=E1", null], ["=A1:B1", null], ["=SUM(", null],
    ];
    for (const [f, want] of cases) expect([f, v(f)]).toEqual([f, want]);
    expect(of([["=B1+1", "=C1+1", 1]])(0, 0)).toBe(3);
    expect(of([["=B1", "=A1"]])(0, 0)).toBeNull();
  });

  it("that fetches, starts a program or names another file is written as words", async () => {
    for (const f of ["=WEBSERVICE(\"http://x\")", "=HYPERLINK(\"http://x\",\"y\")", "=cmd|'/C calc'!A0", "=[Book2]Sheet1!A1", "=IMPORTXML(\"x\",\"y\")", "=INDIRECT(A1)", "==1"]) expect([f, safeFormula(f)]).toEqual([f, false]);
    const { parts } = await made({ kind: "excel", name: "x", sheets: [{ name: "x", rows: [["a"], ["=cmd|'/C calc'!A0"]] }] });
    expect(parts.get("xl/worksheets/sheet1.xml")).not.toContain("<f>");
  });
});

describe("the link to a file", () => {
  const THEN = Date.now() - 30 * 86_400_000;
  const ID = "11111111-2222-4333-8444-555555555555";

  it("opens that file for that person, and is made new for its owner when an old turn is read", () => {
    const url = madeFileUrl(ALICE, ID, { now: THEN });
    const q = new URL(url).searchParams;
    const o = { userId: ALICE, id: ID, exp: q.get("exp"), sig: q.get("sig") };
    expect(verifyMadeFile({ ...o, now: THEN + 1 })).toBe(true);
    expect(verifyMadeFile(o)).toBe(false);
    expect(verifyMadeFile({ ...o, userId: "bob", now: THEN + 1 })).toBe(false);
    expect(verifyFilePicture({ ...o, now: THEN + 1 })).toBe(false);
    expect(madeIdOf(url)).toBe(ID);
    expect(madeIdOf(url.replace(/^https?:\/\/[^/]+/, "https://evil.test"))).toBeNull();
    const fresh = new URL(freshLink(ALICE, url)).searchParams;
    expect(verifyMadeFile({ userId: ALICE, id: ID, exp: fresh.get("exp"), sig: fresh.get("sig") })).toBe(true);
    expect(freshLink("bob", url)).toBe(url);
    expect(freshLink(ALICE, "https://maps.test/x")).toBe("https://maps.test/x");
  });
});

describe("a bot that is asked for a file", () => {
  const word = { kind: "word", name: "Leave letter", text: "# Leave\n\nI will be away on Friday." };
  const kept = () => { const media = new MediaService({ store: new MemoryMediaStore(), blobs: new MemoryBlobStore(), worker: null, speech: null }); return { media, office: officePort(media)! }; };

  it("writes it with room to, keeps it with their files, and leaves the button that opens it", async () => {
    const { media, office } = kept();
    const r = await rig((_s, n) => (n === 0 ? { toolCalls: [toolCall("make_file", word)] } : "Your leave letter is ready."), { ports: { office } });
    const got = await r.bots.ask(ALICE, "keybot", { message: "make me a Word file asking for leave on Friday" });
    expect(got.opens.map((o) => o.label)).toEqual(["Open Leave letter.docx"]);
    const item = await media.store.get(ALICE, madeIdOf(got.opens[0]!.url)!);
    expect(item).toMatchObject({ name: "Leave letter.docx", format: "docx", meta: { made: true }, text: word.text });
    expect((await media.bytesOf(item!))!.subarray(0, 2).toString()).toBe("PK");
    const [first, second] = r.model.of("bot.run");
    expect([first!.maxTokens, first!.capPaise! > 400]).toEqual([FILE_TOKENS, true]);
    expect(second!.messages.at(-1)!.content).not.toContain("http");
  });

  it("is given the usual room for anything else; what was wrong with a file is said back to it", async () => {
    const { office } = kept();
    const r = await rig((_s, n) => (n === 1 ? { toolCalls: [toolCall("make_file", { kind: "excel", name: "x" })] } : "Done."), { ports: { office } });
    await r.bots.ask(ALICE, "keybot", { message: "what is a good way to say no?" });
    const got = await r.bots.ask(ALICE, "keybot", { message: "an excel please" });
    const runsOf = r.model.of("bot.run");
    expect(runsOf[0]!.maxTokens).toBeLessThan(FILE_TOKENS);
    expect(runsOf[2]!.messages.at(-1)!.content).toContain("needs `sheets`");
    expect(got.opens).toEqual([]);
  });

  it("the tool is only X0's own bots', and only where files can be kept", async () => {
    const { office } = kept();
    const named = (s: { tools: ReadonlyArray<{ name: string }> }) => s.tools.map((t) => t.name).includes("make_file");
    const r = await rig(() => "Done.", { ports: { office } });
    await r.bots.ask(ALICE, "keybot", { message: "a word file" });
    await r.bots.ask(ALICE, "lingo", { message: "a word file" }).catch(() => undefined);
    const without = await rig(() => "Done.");
    await without.bots.ask(ALICE, "keybot", { message: "a word file" });
    expect([...r.model.of("bot.run"), ...without.model.of("bot.run")].map(named)).toEqual([true, false, false].slice(0, r.model.of("bot.run").length + 1));
    expect(officePort(new MediaService({ store: new MemoryMediaStore(), blobs: null, worker: null, speech: null }))).toBeNull();
  });

  it("the next message about it has its words in front of it", async () => {
    const { media, office } = kept();
    const one = (await office.make(ALICE, { kind: "excel", name: "Trip", sheets: [{ name: "Trip", rows: [["Item", "Price"], ["Hotel", "₹8,000"]] }] }))!;
    const reg = new AttachmentRegistry();
    registerMedia(reg, media);
    const front = {
      pictures: async () => [], keptFiles: (u: string, ids: readonly string[]) => reg.keptFiles(u, ids),
      readFiles: (u: string, refs: never[], _d: unknown, question: string, o: { chars?: number }) => reg.read(u, refs.map((ref) => ({ ref })), { question, lang: "en", model: {} as never, budget: { maxPaise: 1 }, ...(o.chars ? { chars: o.chars } : {}) }),
    } as never;
    const turns = [{ role: "me" as const }, { role: "bot" as const, opens: [{ url: one.url }] }];
    const ask = (user: string) => openFor(front, user, { refs: [], data: new Map(), question: "change the hotel to 9,000", maxPaise: 60, askPaise: 300, earlier: filesMeant(turns, "change the hotel to 9,000") });
    expect((await ask(ALICE)).files[0]).toMatchObject({ name: "Trip.xlsx", text: expect.stringContaining("| Hotel | ₹8,000 |") });
    expect((await ask("somebody-else")).files).toEqual([]);
  });
});

describe("whether a message is about a file", () => {
  it("in English, Hinglish and Hindi, and not every \"word\"", () => {
    for (const s of ["make an Excel of these", "put it in Word", "isko word me bana do", "ek ppt bana do", "एक्सेल में बना दो", "give me the slides", "MS Word please"]) expect([s, wantsFile(s)]).toEqual([s, true]);
    for (const s of ["in one word, what is this?", "what's the word for tree in Hindi?", "how was my day?"]) expect([s, wantsFile(s)]).toEqual([s, false]);
    expect(wantsFile("change row three", ["Trip.xlsx"])).toBe(true);
  });
});
