/**
 * WHAT A JOB THAT TRANSLATES THE SOFTWARE IS TOLD, AND THE TOOL IT IS GIVEN. Only such a job: every other one keeps the same tools and the same prompt.
 */
import type { ToolDef } from "../brain/types.js";
import { ROOM } from "./fit.js";
import { languagesIn } from "./langs.js";

const ABOUT = /\b(?:locali[sz](?:e[ds]?|ing|ation|able)|internationali[sz]\w*|i18n|l10n)\b/i;
/** "Translate", in the languages people most ask in, and not CSS's translate(…). */
const TRANSLATE = /\btranslat(?:e[ds]?|ing|ions?)\b(?!\s*\(|-)|\b(?:traduc\w*|traduz\w*|tradui\w*|anuvad)|übersetz|अनुवाद/iu;

/** The words alone, for when no model read them. A "translate" counts beside a language or a word for one: code translates all sorts of things. */
export function isLocalizing(text: string): boolean {
  if (ABOUT.test(text)) return true;
  return TRANSLATE.test(text) && (/\blanguages?\b|\blocales?\b|\bidiomas?\b|\blangues?\b|\bSprachen?\b|भाषा/iu.test(text) || languagesIn(text).languages.length > 0);
}

interface LocalizingJob { task: string; classification?: { localizes?: boolean }; localized?: unknown; work: { localizing?: boolean; said?: readonly unknown[] } }

/** What the job was asked for from the start. */
export const taskLocalizes = (s: LocalizingJob): boolean => s.classification?.localizes ?? isLocalizing(s.task);

/**
 * WHETHER A JOB PUTS THE SOFTWARE INTO OTHER LANGUAGES. The model that read the request says so (brain/classify.ts), and a job that has used the tool plainly
 * does; the words are gone by only when no model answered.
 */
export function localizes(s: LocalizingJob): boolean {
  return !!s.localized || !!s.work.localizing || taskLocalizes(s);
}

/** Whether the job is given the tool: or the person has said something since it began, and whether that asks for another language is the working model's to read. */
export const mayLocalize = (s: LocalizingJob): boolean => localizes(s) || !!s.work.said?.length;

export const LOCALIZE_TOOL: ToolDef = {
  name: "localize",
  description: "Translate the software. survey: where its texts are, which languages it has and how far each is, what is still written in the code. translate: whatever is missing, in all the languages given at once "
    + "(or every one the project has), put into its catalogs, with placeholders, tags and plurals checked. One call does it all, however much it is. texts: strings you give, translated and handed back, for a file translate cannot write.",
  parameters: {
    type: "object", additionalProperties: false, required: ["action"],
    properties: {
      action: { type: "string", enum: ["survey", "translate", "texts"] },
      languages: { type: "array", items: { type: "string" }, description: "Tags: hi, es, pt-BR." },
      files: { type: "array", items: { type: "string" }, description: "Only these catalogs or folders." },
      keys: { type: "array", items: { type: "string" }, description: "Only these keys and what is under them (settings, home.title)." },
      style: { type: "string", description: "How it should sound, words to keep: what the person said about it." },
      redo: { type: "boolean", description: "Do again what is already translated." },
      from: { type: "string", description: "The language the texts are written in, when it is not the one survey says." },
      texts: { type: "object", description: 'For texts: {"key": "text"}, a counted one {"one": "…", "other": "…"}.' },
    },
  },
};

export function localizeBrief(): string {
  return [
    "This job puts the software into other languages, so that a person there would take it for made there: their words, their formats, and components that fit them.",
    "- Start with localize survey, which reads the whole project, and take its word for where the texts are.",
    "- Move the texts the task covers into the source language's catalog first, with the library the project uses, or the usual one for its framework.",
    "- Name keys as the project names its others.",
    "- Leave logs, ids, test names and what only developers read where they are.",
    "- Keep a sentence one string with placeholders, and a count in the library's plurals.",
    "- Send dates, numbers, money, units, lists and sorting through the library's formatters, with the reader's locale.",
    `- The components survey names, and any you meet: ${ROOM}`,
    "- In a language read from the right, turn round the icons that point, and leave phone numbers and codes as they are.",
    "- Then call localize translate once, with every language and what the person said about tone, and again after you change source strings.",
    "- Never write, edit or read back a translation yourself: they are checked.",
    "- Do the whole of it in this job, however big, folder by folder; it is checked and committed to this job's branch as you go.",
    "- See survey for what remains, do what it leaves to you, then run the project's checks.",
    "- Mend what comes back when the app is run and measured in every language.",
    "- Name in your summary what in the product is made for one place and is the owner's to decide.",
  ].join("\n");
}
