/**
 * THE BOT'S OWN WAY TO MAKE A FILE: the make_file tool, and where the file is kept (docs/office.md).
 *
 *   MAKE_FILE_TOOL                 the bot writes everything in the file itself; one call makes it
 *   runMakeFile(port, user, args)  what it was given is checked, the file is made and kept, and its link comes back
 *   officePort(media)              kept with the person's own files, for as long as those are; null where files cannot be kept
 *   wantsFile(message, files)      whether a message is about such a file, so the turn is given room to write one
 */
import type { ToolDef } from "../code/brain/gateway.js";
import { canLink, madeFileUrl } from "../media/link.js";
import type { MediaService } from "../media/service.js";
import { makeOffice, OFFICE_LIMITS as L, readAsk, type OfficeAsk } from "./index.js";

export interface MadeOffice { id: string; name: string; url: string }

export interface OfficePort { make(userId: string, ask: OfficeAsk): Promise<MadeOffice | null> }

/** What one file may take the bot to write, in tokens: about eight pages, or three hundred rows. */
export const FILE_TOKENS = 6_000;

const str = (description: string, maxLength?: number) => ({ type: "string" as const, description, ...(maxLength ? { maxLength } : {}) });

export const MAKE_FILE_TOOL: ToolDef = {
  name: "make_file",
  description:
    "Make a Word, Excel or PowerPoint file they can open, print or send, only when they want a file. Write everything in it yourself, whole and "
    + "finished, with no gaps left to fill. To change one made before, make it again in full with the change.",
  parameters: {
    type: "object", additionalProperties: false, required: ["kind", "name"],
    properties: {
      kind: { type: "string", enum: ["word", "excel", "powerpoint"] },
      name: str("The file's name, short, in their language.", L.name),
      text: str("word: the whole document in Markdown. Its title first, as a # heading."),
      sheets: {
        type: "array", maxItems: L.sheets, description: "excel: each sheet, its headings as the first row. Totals and anything worked out are formulas, as =SUM(C2:C9). Dates are 2026-01-31.",
        items: { type: "object", additionalProperties: false, required: ["name", "rows"], properties: { name: str("The sheet's name.", 31), rows: { type: "array", items: { type: "array", items: { type: ["string", "number", "boolean", "null"] } } } } },
      },
      slides: {
        type: "array", maxItems: L.slides, description: "powerpoint: each slide. The first is the cover: a title, and one line of text.",
        items: {
          type: "object", additionalProperties: false, required: ["title"],
          properties: {
            title: str("What the slide says, as a short line."), points: { type: "array", maxItems: L.points, items: { type: "string" }, description: "Up to six short points." },
            text: str("A line or two in place of points, or over a table."), table: { type: "array", items: { type: "array", items: { type: "string" } }, description: "Rows of a small table, its headings first." },
          },
        },
      },
    },
  },
};

export async function runMakeFile(port: OfficePort, userId: string, args: Record<string, unknown>): Promise<{ ok: true; file: MadeOffice } | { ok: false; why: string }> {
  const got = readAsk(args);
  if (!got.ok) return got;
  const file = await port.make(userId, got.ask).catch(() => null);
  return file ? { ok: true, file } : { ok: false, why: "The file could not be made just now. Nothing was kept. Say so, and offer the words here instead." };
}

export function officePort(media: Pick<MediaService, "keepMade" | "keepsBytes"> | null | undefined, now: () => number = Date.now): OfficePort | null {
  if (!media?.keepsBytes) return null;
  return {
    async make(userId, ask) {
      const made = await makeOffice(ask, new Date(now()));
      const item = await media.keepMade(userId, made);
      return item && canLink(userId, item.id) ? { id: item.id, name: made.name, url: madeFileUrl(userId, item.id) } : null;
    },
  };
}

// "Word" is only the program where it is said as one: "in one word" is not a file.
const NAMES = /\b(?:(?:ms|microsoft)\s+word|(?:in|to|into|as)\s+word(?!\s+for)|word\s+(?:file|doc\w*|format|version|me|mein|mai|ban\w*)|excel|power\s?point|ppts?|docx?|xlsx?|pptx?|spread\s?sheets?|sheets?|slides?|decks?|presentations?|documents?|files?|reports?|invoices?|bills?|letters?|agreements?|contracts?|resumes?|cvs?|timetables?|budgets?|trackers?)\b|वर्ड|एक्सेल|पावर\s?पॉइंट|पीपीटी|शीट|स्लाइड|प्रेज़?ेंटेशन|फ़?ाइल|दस्तावेज़?|रिपोर्ट|इनवॉइस|चिट्ठी|बायोडाटा/iu;
const OFFICE_NAME = /\.(?:docx|xlsx|pptx)$/i;

export const wantsFile = (message: string, files: readonly string[] = []): boolean => NAMES.test(message) || files.some((n) => OFFICE_NAME.test(n));
