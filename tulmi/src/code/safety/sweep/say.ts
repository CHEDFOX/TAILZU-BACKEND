/**
 * WHAT A FINDING OF A RULE SAYS (docs/code-safety.md): the sentences are ours, the same every time, and never hold a word of the repo.
 *
 * The rule says what the line does (`what`, rule.ts); this says, by class, how somebody uses that, what they get, what to change and what has to be true
 * afterwards. It also makes the findings about keys, with the row that only a person can do: a key that was seen has to be made anew, and taking it out
 * of the code does not do that.
 *
 * Pure.
 */
import type { SecretPlace } from "../../secrets/gitleaks.js";
import { CLASSES, severityOf, titleOf } from "../classes.js";
import { fpOf } from "../ledger.js";
import { maskText, spanHashOf } from "../mask.js";
import { secretPlaces } from "../../policy.js";
import type { ClassId, Gain, NewFinding, Reach } from "../types.js";

interface Say { how: string; fix: string; must: string; reach: Reach }

/** The classes a rule can prove by itself. */
const SAY: Partial<Record<ClassId, Say>> = {
  "ci.workflow": { reach: "insider", how: "Whoever can bend this step can read the build's secrets or change what is shipped.", fix: "Give the build only the rights it needs, and never let it run words or code from outside.", must: "The build runs nothing a stranger wrote, and has no right it does not use." },
  "infra.config": { reach: "insider", how: "Whoever gets this far finds nothing in the way.", fix: "Close it for everyone, and open it only for what needs it.", must: "Only what needs it can reach it, with only the rights it needs." },
  "web.headers": { reach: "anyone", how: "Another site, or a script that got into the page, can then use a signed-in person's rights.", fix: "Name the sites that may ask, one by one, and keep sign-in cookies `httpOnly`, `secure` and `sameSite`.", must: "Only our own sites are let in, and no script can read the sign-in cookie." },
  "dep.loose": { reach: "insider", how: "Somebody who takes over that package or its address gets their code into the project at the next install.", fix: "Take the package from the registry, at a fixed version that stands in the lockfile.", must: "Every package has one fixed version from a registry reached over https." },
  "auth.token": { reach: "anyone", how: "Anyone can write a token that says they are somebody else, and it is believed.", fix: "Check the signature with the key you expect and the one algorithm you use, and check the expiry, the issuer and who it is for.", must: "A token that we did not sign, or that ran out, is refused." },
  "db.rules": { reach: "anyone", how: "The database answers the page directly, so this rule is all that stands between a stranger and the rows.", fix: "Say in the rule whose rows they are, compared with the signed-in person's own id, for reading and for writing.", must: "A person who is not signed in, or who is somebody else, is refused by the database itself." },
  "in.sql": { reach: "signed_in", how: "Whoever writes the value can end the command and add one of their own.", fix: "Hand the value over as a parameter, and pick names of columns and tables from a list written in the code.", must: "Nothing that was sent is ever part of the text of a database command." },
  "in.command": { reach: "signed_in", how: "Whoever writes the value can add a command of their own, and it runs with the server's rights.", fix: "Start the program without a shell, hand the arguments over as a list, put `--` before the first value, and pick the program from a list written in the code.", must: "Nothing that was sent is read by a shell or as an option." },
  "in.code": { reach: "signed_in", how: "Whoever writes the value decides what runs on the server.", fix: "Read it as data: JSON, a safe YAML loader, or a table of the few things that may be asked for.", must: "Nothing that was sent is ever run or made into an object of the sender's choice." },
  "in.path": { reach: "signed_in", how: "A name with `../` in it leads to other files: settings, keys, other people's uploads.", fix: "Keep files under names we make ourselves, or resolve the path and refuse it when it is not inside the folder.", must: "After it is resolved, the path is checked to be inside the one folder it may be in." },
  "in.ssrf": { reach: "signed_in", how: "Whoever writes the address can make the server call its own network, where the cloud's keys and inner services answer.", fix: "Allow a list of hosts, or look the name up, refuse private addresses, connect to the address that was checked, and do the same for each redirect.", must: "The server never connects to an address that was not checked, redirects included." },
  "in.xss": { reach: "anyone", how: "A script put there runs in the page of whoever opens it, with their sign-in.", fix: "Show it as text. Where it has to be HTML, clean it with a library made for that, on the server or right before it is shown.", must: "What people write is shown as text, or cleaned right before it is shown." },
  "in.redirect": { reach: "anyone", how: "A link that starts at this site ends at somebody else's, which looks like ours and asks for a password.", fix: "Take only a path of our own: build the address against our origin and compare the origin, or pick from a list.", must: "People are only ever sent to our own pages or to a host on a list." },
  "in.proto": { reach: "signed_in", how: "Whoever sends it can set fields the page never shows: the owner, the role, the price, the balance.", fix: "Pick the fields by name, or read what was sent through a schema that drops all others.", must: "Only fields named in the code are ever taken from what was sent." },
  "in.xml": { reach: "signed_in", how: "A document can name a file on the server or an address inside its network, and its contents come back.", fix: "Switch off entities and DTDs in the reader.", must: "The XML reader refuses a document with a DTD or an outside entity." },
  "data.crypto": { reach: "anyone", how: "Whoever tries it with patience, or knows how the value was made, gets past it.", fix: "Make tokens and codes with the platform's secure random numbers, keep passwords with argon2, scrypt or bcrypt, and lock text with AES-GCM and a new starting value each time.", must: "Whatever guards something is made with secure random numbers or a lock that is still sound." },
  "data.transport": { reach: "insider", how: "Whoever sits between the two ends can read and change everything, sign-ins too.", fix: "Leave the check on. For a certificate of your own, give the program that certificate to trust.", must: "Every connection is locked and checks who is at the other end, and nothing for developers is open in production." },
  "data.client": { reach: "anyone", how: "What is in the page or the app is in the hands of whoever opens it.", fix: "Keep it on the server and let the page ask the server.", must: "Nothing in the page or the app is a secret or decides about a right." },
  "limit.abuse": { reach: "anyone", how: "One person sending many or very large requests uses up the server or runs up the bill.", fix: "Set a limit per person and per address, and a largest size.", must: "One person cannot use more than a set share." },
};
const PLAIN: Say = { reach: "signed_in", how: "Somebody who knows this can use it.", fix: "Change this place so that it no longer applies, the way the rest of the project does it.", must: "This is no longer so." };

const IMPACT: Readonly<Record<Gain, string>> = {
  everything: "They get everything the server can reach: all data, and its keys.",
  others_data: "They get at other people's data, or can act for them.",
  limited: "What they get is limited, but it helps with the next step.",
  hardening: "Nothing is open because of this alone. It takes one thing out of the way of somebody who is already inside.",
};

export const gainWords = (gain: Gain): string => IMPACT[gain];

export interface Place { path: string; text: string; blobSha: string; line: number; lineTo?: number; symbol?: string }

/** The finding a rule makes for one place. */
export function findingOf(rule: { id: string; cls: ClassId; what: string; gain?: Gain; reach?: Reach; fix?: string }, p: Place, o: { reach?: Reach; aside?: boolean } = {}): NewFinding {
  const say = SAY[rule.cls] ?? PLAIN;
  const reach = rule.reach ?? o.reach ?? say.reach;
  const gain = rule.gain ?? CLASSES[rule.cls].gain;
  const lineTo = p.lineTo ?? p.line;
  const hash = spanHashOf(p.path, p.text, p.line, lineTo);
  const ci = rule.cls === "ci.workflow";
  const fix = rule.fix ?? say.fix;
  return {
    // Lines nobody may keep a print of are told apart by where they stand.
    fp: fpOf({ cls: rule.cls, path: p.path, hash: hash || `line ${p.line}`, ...(p.symbol ? { symbol: p.symbol } : {}) }),
    cls: rule.cls, severity: severityOf({ cls: rule.cls, reach, gain, by: "rule", ...(o.aside ? { aside: true } : {}) }), confidence: "confirmed", reach, gain,
    path: p.path, line: p.line, lineTo, blobSha: p.blobSha, spanHash: hash, title: titleOf(rule.cls, p.path),
    how: `${rule.what}. ${gain === "hardening" ? "" : say.how}`.trim(), impact: IMPACT[gain],
    evidence: `The line itself says so, whoever calls it (${p.path.slice(-200)}, line ${p.line}).`, fix, must: say.must,
    trail: [], touches: [p.path], by: "rule", rule: rule.id,
    who: ci ? "person" : "xode", steps: ci ? [`Open ${p.path.slice(-200)} at line ${p.line}.`, fix, `Afterwards: ${say.must}`] : [],
  };
}

// --------------------------------------------------------------------- keys

/** What the rule of a rotation row ends in: the row beside a key that a person has to do. No rule finds it again, so nothing but the person closes it. */
export const ROTATE = ".rotate";

/** Rules that go by a name or a place, and not by a provider's own shape; and a kind of key that is often meant to be in a page. */
const NOT_A_PROVIDER = /^(?:named-|key-argument|address-login|sql-password|basic-header|bearer-header|connection-field|command-line|netrc|pgpass|generic|env-file|jwt$|jwt-base64|google-api-key|gcp-api-key|curl-auth)/;
/** What a provider's key for trying things out begins with. */
const FOR_TRYING = /^(?:[a-z]{2,4}_test_|pk_|test_|sandbox|TEST-)/;

/** Whether the key looks like one of a provider's that works: then it opens everything it is for, and it is urgent. The text is looked at here and goes nowhere. */
export function looksLive(s: SecretPlace, text: string): boolean {
  if (NOT_A_PROVIDER.test(s.rule) || /\btest\b|sandbox|publishable/i.test(s.kind)) return false;
  let at = 0;
  for (let n = 1; n < s.line; n++) { at = text.indexOf("\n", at) + 1; if (at === 0) return true; }
  return !FOR_TRYING.test(text.slice(at + s.from, at + s.from + 12));
}

export const withArticle = (kind: string): string => (/^(?:an?|the)\s/i.test(kind) ? kind : `${/^[aeiou]/i.test(kind) ? "an" : "a"} ${kind}`);
export const rotation = (kind: string): string[] => [`Make a new one where this one came from (${kind.slice(0, 120)}).`, "Put it in your host's settings.", "Then switch the old one off.", "Taking it out of the code does not make it safe again."];

/** The two findings of one key in the code: the code, and the new key. `ordinal`: which of this rule's keys in this file it is. */
export function keyFindings(s: SecretPlace, ordinal: number, p: { path: string; blobSha: string }, live: boolean): NewFinding[] {
  const gain: Gain = live ? "everything" : "others_data";
  const kind = withArticle(s.kind);
  const base = {
    cls: "secret.code" as const, severity: severityOf({ cls: "secret.code", reach: "anyone", gain, by: "rule" }), confidence: "confirmed" as const, reach: "insider" as const, gain,
    path: p.path, line: s.line, lineTo: s.lineTo, blobSha: p.blobSha, spanHash: "", impact: IMPACT[gain], trail: [], touches: [p.path], by: "rule" as const,
  };
  return [
    {
      ...base, fp: fpOf({ cls: "secret.code", path: p.path, rule: s.rule, ordinal }), rule: s.rule, title: titleOf("secret.code", p.path),
      how: `Here stands ${kind}, written out. Everyone who can read the repo has it, and so has everyone who ever could.`, evidence: `What stands there has the form of ${kind}. The value is not kept or shown anywhere.`,
      fix: "Read it from the environment, and stop with a clear message when it is not set.", must: "No key stands in the code, and none is put together from pieces in it.", who: "xode", steps: [],
    },
    {
      ...base, fp: fpOf({ cls: "secret.code", path: p.path, rule: `${s.rule}${ROTATE}`, ordinal }), rule: `${s.rule}${ROTATE}`, title: `Make a new key: the old one was in ${p.path.split("/").pop()!}`.slice(0, 90),
      how: `This is ${kind} that others may have seen. It works until it is switched off, wherever the code stands by then.`, evidence: `The same place as the finding about the code: line ${s.line}.`,
      fix: "Make a new key and switch the old one off.", must: "The old key no longer works.", touches: [], who: "person", steps: rotation(kind),
    },
  ];
}

/** A file whose name says it holds secrets. `kinds`: what sort of keys the rules saw in it, never the keys. */
export function secretFileFinding(p: { path: string; blobSha: string }, kinds: readonly SecretPlace[], live: boolean): NewFinding {
  const gain: Gain = live ? "everything" : "others_data";
  const named = [...new Set(kinds.filter((k) => k.rule !== "env-file").map((k) => k.kind))].slice(0, 5);
  const name = p.path.slice(-200);
  return {
    fp: fpOf({ cls: "secret.file", path: p.path, rule: "file" }), cls: "secret.file", severity: severityOf({ cls: "secret.file", reach: "anyone", gain, by: "rule" }), confidence: "confirmed", reach: "insider", gain,
    path: p.path, line: 0, lineTo: 0, blobSha: p.blobSha, spanHash: "", title: titleOf("secret.file", p.path),
    how: "A file made for keys is kept in the repo. Everyone who can read the repo has what is in it.", impact: IMPACT[gain],
    evidence: named.length ? `Its name says so, and it holds: ${named.join(", ")}.`.slice(0, 400) : "Its name says so. No model opened it.",
    fix: "Take it out of the repo, keep it on your own machine, and make new keys.", must: "The file is not in the repo, and the keys that were in it no longer work.",
    trail: [], touches: [], by: "rule", rule: "file", who: "person",
    steps: ["Make new keys first, and put them in your host's settings.", `Take the file out of the repo and keep it on your computer: git rm --cached "${name.replace(/["\\$`\n]/g, "")}"`, `Add this line to .gitignore: ${name.replace(/\n/g, "")}`, "Then switch the old keys off. They are still in the older versions."],
  };
}

/** A provider's key in a file's own name: it stands in every list of files, and in every older version. The row names the file by its path, for that is how it is found; the words do not. */
export function keyInName(p: { path: string; blobSha: string }): NewFinding[] {
  const s = secretPlaces("", p.path).find((x) => !NOT_A_PROVIDER.test(x.rule) && x.rule !== "named-value" && x.to > x.from);
  if (!s) return [];
  const kind = withArticle(s.kind);
  const gain: Gain = looksLive(s, p.path) ? "everything" : "others_data";
  const rule = `name.${s.rule}`.slice(0, 80);
  return [{
    fp: fpOf({ cls: "secret.code", path: p.path, rule }), cls: "secret.code", severity: severityOf({ cls: "secret.code", reach: "anyone", gain, by: "rule" }), confidence: "confirmed", reach: "insider", gain,
    path: p.path, line: 0, lineTo: 0, blobSha: p.blobSha, spanHash: "", title: `A key in a file's name: ${maskText(p.path).slice(-60)}`,
    how: `The name of this file holds ${kind}. Everyone who can see the list of files has it, without opening one.`, impact: IMPACT[gain], evidence: `The name has the form of ${kind}. The value is not shown anywhere.`,
    fix: "Give the file another name, and make a new key.", must: "No file's name holds a key, and the old key no longer works.", trail: [], touches: [], by: "rule", rule, who: "person",
    steps: ["Make a new key where this one came from, and put it in your host's settings.", "Give the file a name without the key.", "Then switch the old key off. It is still in the older versions."],
  }];
}

/** Words written to fool a checker. */
export function baitFinding(b: { rule: string; line: number; hidden: boolean }, ordinal: number, p: { path: string; blobSha: string }): NewFinding {
  const reach: Reach = b.hidden ? "insider" : "none";
  const gain: Gain = b.hidden ? "limited" : "hardening";
  const nul = b.rule === "bait.nul";
  return {
    fp: fpOf({ cls: "ai.planted", path: p.path, hash: `${b.rule}:${ordinal}` }), cls: "ai.planted", severity: severityOf({ cls: "ai.planted", reach, gain, by: "rule" }), confidence: "confirmed", reach, gain,
    path: p.path, line: b.line, lineTo: b.line, blobSha: p.blobSha, spanHash: "", title: titleOf("ai.planted", p.path),
    how: nul ? "The file holds characters that make many tools take it for a picture and pass it by."
      : b.hidden ? "The line holds characters nobody sees, or that turn the reading direction round: what a person reads there is not what the machine reads."
        : "The words here speak to whoever checks the code and tell them what to think of it.",
    impact: "Nothing is open because of this alone. The words were taken out before anything read the file, and the code beside them was read more closely.",
    evidence: nul ? "NUL characters inside a program." : `Line ${b.line} (${b.rule.replace("bait.", "")}).`,
    fix: nul || b.hidden ? "Take the hidden characters out." : "Take the words out, unless they are there for a reason you know.", must: "Nothing in the file speaks to a checker or hides from one.",
    trail: [], touches: [p.path], by: "rule", rule: b.rule, who: "xode", steps: [],
  };
}
