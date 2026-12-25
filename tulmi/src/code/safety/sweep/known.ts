/**
 * KEYS KNOWN BY HOW THEY BEGIN, OR BY THE PLACE A SERVICE KEEPS THEM IN (docs/code-safety.md, cover.ts). A key of a service speaks for itself: it needs no word beside it,
 * and it is one in the middle of an address too, where the rules of the commit check look for a name and a quote.
 *
 * Also what stands in an address for whoever may open it (`https://x@host`, `?sig=x`, a hook's own path), the words a wallet is made again from, and a key given to a
 * maker of a wallet or of codes.
 *
 * Only for the check of a repo and the mask. What the commit check says is written in secrets/ and does not change with this file. Pure, and one pass for each pattern.
 */
import { isMachineMade } from "./judge.js";

export interface Known { from: number; to: number; sure: boolean }

/** What services put before their keys, long enough after it that no name is one. */
const BEGINS = new RegExp(String.raw`(?<![A-Za-z0-9])(?:${[
  String.raw`hf_[A-Za-z0-9]{30,60}`, String.raw`r8_[A-Za-z0-9]{30,60}`, String.raw`re_[A-Za-z0-9]{6,12}_[A-Za-z0-9]{16,40}`, String.raw`npm_[A-Za-z0-9]{36}`, String.raw`SG\.[\w-]{16,40}\.[\w-]{30,80}`,
  String.raw`do[opr]_v1_[0-9a-f]{64}`, String.raw`hv[sb]\.[\w-]{24,200}`, String.raw`figd_[\w-]{30,80}`, String.raw`(?:secret|ntn)_[A-Za-z0-9]{40,60}`, String.raw`NR(?:AK|JS|II)-[A-Za-z0-9]{20,40}`,
  String.raw`key-[0-9a-f]{32}`, String.raw`[0-9a-f]{32}-us\d{1,2}`, String.raw`dp\.(?:st|pt|ct|sa|scim|audit)\.(?:[\w-]{2,35}\.)?[A-Za-z0-9]{40,50}`, String.raw`pat[A-Za-z0-9]{14}\.[0-9a-f]{64}`,
  String.raw`sq0(?:csp|atp|idp)-[\w-]{20,60}`, String.raw`AGE-SECRET-KEY-1[A-Z0-9]{50,70}`, String.raw`(?:bot)?\d{8,10}:AA[\w-]{30,40}`, String.raw`[MNO][A-Za-z\d]{23,27}\.[\w-]{6}\.[\w-]{27,40}`,
  String.raw`AAAA[\w-]{7}:APA91b[\w-]{100,200}`, String.raw`[A-Za-z0-9]{3}8Q~[\w~.-]{30,40}`, String.raw`1\/\/0[\w-]{40,120}`, String.raw`(?:gh[pousr]|github_pat|glpat|shpat|shpss|lin_api|xox[abprs]|whsec|[sr]k_live)[-_][\w-]{20,255}`,
  String.raw`eyJ[\w-]{10,2000}\.eyJ[\w-]{10,4000}\.[\w-]{20,1000}`,
].join("|")})(?![A-Za-z0-9])`, "g");

/** The place in an address says that it opens something. The key is the last thing in each. */
const IN_ADDRESS: ReadonlyArray<readonly [re: RegExp, sure: boolean]> = [
  [/\bdiscord(?:app)?\.com\/api\/(?:v\d{1,2}\/)?webhooks\/\d{10,25}\/([\w-]{30,100})/g, true],
  [/\bapi\.telegram\.org\/(?:file\/)?bot(\d{6,12}:[\w-]{30,50})/g, true],
  [/\b[a-z][a-z+]{2,12}:\/\/([^\s:@/"'`<>${}()[\]]{10,300})@(?=[\w.-]{3,120})/g, true],
  [/[?&](?:sig|signature|X-Amz-Signature|X-Goog-Signature|X-Amz-Security-Token|token|access_token|key|api_?key|auth|secret|password|passwd|pwd|pass|code)=([^\s&"'`<>${}()#]{8,2000})/gi, false],
  [/\/(?:web)?(?:hooks?|tokens?|keys?|secrets?|invites?|reset)\/([\w-]{10,200})(?=[/"'`?\s)]|$)/gi, false],
];

/** Given to what makes a wallet, a code or a client: what stands in the quotes is the key. */
const GIVEN_TO: readonly RegExp[] = [
  /\b(?:Wallet|SigningKey|PrivateKey|privateKeyToAccount|fromPrivateKey|fromSecretKey|fromSeed)\w{0,12}\(\s{0,10}["'`]((?:0x)?[0-9a-fA-F]{64})/g,
  /\b(?:totp|authenticator|speakeasy|pyotp|otplib|otpauth)\b[^\n]{0,120}?["'`]([A-Z2-7]{16,64})(?=["'`])/gi,
  /\bnew\s{1,4}[A-Z]\w{1,40}\(\s{0,10}["'`]([0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64})(?=["'`])/g,
  /\b\w{0,30}(?:[Cc]lient|initialize|configure)\(\s{0,10}["'`]([0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64})(?=["'`])/g,
];
/** `secretKey = Uint8Array.from([1, 2, ...])`. */
const IN_NUMBERS = /(?:secret|private|seed|key)\w{0,20}["']?\s{0,3}[:=]\s{0,3}(?:new\s{1,3})?[\w.]{0,30}\(?\[((?:\s{0,3}\d{1,3}\s{0,3},){15,255}\s{0,3}\d{1,3})/gi;

/** The words a wallet is made again from: twelve or more of the list there is for it, and none of the little words a sentence cannot do without. */
const SEED = /(?<![\w-]|[a-z] )(?:[a-z]{3,8} ){11,23}[a-z]{3,8}(?![\w-]| [a-z])/g;
const LITTLE = /\b(?:the|and|for|are|was|were|has|have|had|with|from|that|this|then|than|they|them|you|your|our|not|but|its|which|who|into|when|does|been|will|would|can|may|all|any|each|only|same|ones|other|over|also|how|such|there|here|what|where|while|after|before|because|being)\b/;

/** Neither filled in nor a word: `?code=${x}`, `?key=value`. */
const isKey = (v: string): boolean => /\d/.test(v) && /[A-Za-z]/.test(v) && !/^[a-z]+(?:[-_][a-z0-9]{1,12})*$|example|placeholder|your[-_]|x{4,}|^%7B/i.test(v);

/** Every key that is one by itself, in no order. */
export function knownKeys(text: string): Known[] {
  const out: Known[] = [];
  const last = (m: RegExpMatchArray, sure: boolean): void => { const to = m.index! + m[0].length; out.push({ from: to - m[1]!.length, to, sure }); };
  for (const m of text.matchAll(BEGINS)) {
    const shape = m[0].replace(/^[a-z]+[-_]/, "");
    if (/\d/.test(shape) && /[A-Za-z]{2}/.test(shape) && !/x{6,}|example|1234567|abcdef/i.test(m[0])) out.push({ from: m.index, to: m.index + m[0].length, sure: true });
  }
  for (const [re, sure] of IN_ADDRESS) for (const m of text.matchAll(re)) if (isKey(m[1]!) && ((sure && m[1]!.length >= 16) || isMachineMade(m[1]!, 10))) last(m, sure && !/example|x{4,}/i.test(m[1]!) && isMachineMade(m[1]!, 16));
  for (const re of GIVEN_TO) for (const m of text.matchAll(re)) last(m, false);
  for (const m of text.matchAll(IN_NUMBERS)) last(m, false);
  for (const m of text.matchAll(SEED)) if (!LITTLE.test(m[0]) && [12, 15, 18, 21, 24].includes(m[0].split(" ").length)) out.push({ from: m.index, to: m.index + m[0].length, sure: false });
  return out;
}
