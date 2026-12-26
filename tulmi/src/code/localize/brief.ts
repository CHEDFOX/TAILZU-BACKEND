/**
 * WHAT A JOB THAT TRANSLATES THE SOFTWARE IS TOLD, AND THE TOOL IT IS GIVEN. Only such a job: every other one keeps the same tools and the same prompt.
 */
import type { ToolDef } from "../brain/types.js";
import { ROOM } from "./fit.js";
import { languagesIn } from "./langs.js";

const ABOUT = /\b(?:locali[sz](?:e[ds]?|ing|ation|able)|internationali[sz]\w*|i18n|l10n)\b/i;
/** "Translate", in the languages people most ask in, and not CSS's translate(…). */
const TRANSLATE = /\btranslat(?:e[ds]?|ing|ions?)\b(?!\s*\(|-)|\b(?:traduc\w*|traduz\w*|tradui\w*|anuvad)|übersetz|अनुवाद/iu;

/** Whether what was asked is to put the software into other languages. A "translate" counts beside a language or a word for one: code translates all sorts of things. */
export function isLocalizing(text: string): boolean {
  if (ABOUT.test(text)) return true;
  return TRANSLATE.test(text) && (/\blanguages?\b|\blocales?\b|\bidiomas?\b|\blangues?\b|\bSprachen?\b|भाषा/iu.test(text) || languagesIn(text).languages.length > 0);
}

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

export function localizeBrief(task: string): string {
  if (!isLocalizing(task)) return "";
  return [
    "This job puts the software into other languages, so that a person there would take it for made there: their words, their formats, and components that fit them. How:",
    "- Start with localize survey. It reads the whole project: its texts, what each stands on, and the components that will not grow. Do not go looking for them file by file.",
    "- Texts still written in the code: move those the task covers into the source language's catalog first, with the library the project already uses (or the usual one for its framework where there is none), keys named as its others are. "
      + "A sentence stays one string with placeholders, never pieces joined in code; a count uses the library's plurals; dates, numbers, money, units, lists and sorting go through its formatters with the reader's locale, never a format written out. Leave logs, ids, test names and what only developers read.",
    `- The components survey names, and any you meet: ${ROOM} Right to left too, where a language is: icons that point (back, next) turn round, a phone number or code does not.`,
    "- Then localize translate, once, with every language and what the person said about tone. It studies the product, looks up how its kind is worded in each region, and keeps what it settled in .xode/localization.json. "
      + "Never write or edit a translation yourself, and do not read the translated files back: they are checked. "
      + "It does only what is missing, so call it again after you add or change source strings.",
    "- Do the whole of it in this job, however big: never leave a part for later or ask to go on. As work piles up it is checked and committed to this job's branch for you, and you carry on with what is left. "
      + "In a big project move the texts out folder by folder, several files in a turn, and see survey for what remains.",
    "- Do what it says is still yours (the list of languages, right to left), then run the project's checks. After that the app is run with every language in it and measured: what does not fit comes back to you to mend.",
    "- Name in your summary what in the product itself is made for one place and is the owner's to decide: a payment way, an address form, a phone prefix, legal text, a picture with words in it.",
  ].join("\n");
}
