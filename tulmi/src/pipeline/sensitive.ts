/**
 * WHERE AWARENESS STOPS. The clients do not read a password field, a banking
 * app, or a private browser window — but the server is the last gate, so it
 * checks too: a request marked private, or one whose app reads as money or
 * health, is written from what they said alone. No surroundings off the
 * screen, and not even their own prior text, because in these apps that text
 * is a balance, a card number, a diagnosis.
 *
 * Matched on the app NAME the client sends ("Chase", "HDFC Bank: NetBanking",
 * "1Password", "Chrome: Amazon.in"), loosely, because that name is all the
 * server has. A false match costs only a little context on one message; a
 * miss would send a bank statement to the model.
 *
 * WHOSE WINDOW IT IS, NOT WHAT IS WRITTEN IN IT. A window's title comes here
 * too, and a word in one is not a bank: "Wallet for men - Amazon.in", "Health
 * benefits of tea - Google Search", "Chase Atlantic - Spotify" are a shop, a
 * search and a song. The site part of a title (its last) is read as loosely as
 * a name; any other part counts only where it is one ("HDFC Bank - Login").
 * The desktop's twin, with the same lists: src/context/frontApp.js
 * sensitiveWindow.
 */
const SENSITIVE = /\b(?:bank|banking|netbanking|chase|wells\s*fargo|citi(?:bank)?|barclays|hsbc|lloyds|santander|hdfc|icici|axis|kotak|sbi|paytm|phonepe|gpay|google\s*pay|venmo|zelle|cash\s*app|revolut|monzo|wise|coinbase|binance|metamask|robinhood|fidelity|schwab|paypal|stripe|credit\s*card|debit\s*card|1password|bitwarden|lastpass|dashlane|keeper|authenticator|wallet|tax|irs|hmrc|health|patient|medical|clinic|hospital|insur\w*)\b/i;

/** Of those words, the ones that are a bank's, a wallet's or a clinic's own name wherever they stand as a name… */
const OWN_NAME = /\b(?:bank|banking|netbanking|wells\s*fargo|citibank|barclays|hsbc|lloyds|santander|hdfc|icici|kotak|sbi|paytm|phonepe|gpay|google\s*pay|venmo|zelle|cash\s*app|revolut|monzo|coinbase|binance|metamask|robinhood|schwab|paypal|1password|bitwarden|lastpass|dashlane|irs|hmrc|clinic|hospital)\b/i;
/** …and the ones that are only when nothing else is said with them: "Chase", but not "Chase Atlantic". */
const NAME_ALONE = /^(?:chase|citi|axis|wise|fidelity|keeper|authenticator|stripe|patient\s+portal)$/i;
/** In a browser such a name with more said after it may be the bank's own page ("Chase Online"), and a title has no address to tell: taken to be one. */
const MAYBE_NAME = /^(?:chase|citi|axis|wise|fidelity|keeper|authenticator|stripe)\b/i;
/** Written as a name is ("HDFC Bank", "Welcome to SBI"), not as a sentence ("How to open a bank account"). */
const nameLike = (p: string): boolean => {
  const w = p.split(/\s+/);
  return w.length <= 6 && w.every((x) => /^(?:[\p{Lu}\p{N}]|(?:of|the|and|to|&)$)/u.test(x));
};
const IS_HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
/** A browser's own words in its title, and in the label the apps send ("Chrome: …"). */
const BROWSER = /^(?:google chrome|chrome|chromium|microsoft\s*edge|msedge|edge|mozilla firefox|firefox|brave|brave browser|safari|opera|vivaldi|arc|zen|personal|work|profile \d+|and \d+ more pages?)$/i;

/** The screen text, bounded: one blob, its fence tags gone, cut to a few
 *  thousand characters from the END (in a chat the newest lines, nearest the
 *  field, are what a reply answers). Oversized input never rejects a
 *  dictation — the screen is a help, not the message. */
const SURROUNDINGS_MAX = 4000;
export function capSurroundings(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!s) return undefined;
  return (s.length > SURROUNDINGS_MAX ? s.slice(-SURROUNDINGS_MAX) : s);
}

/** True when this app's screen should not be read (money, health, secrets). An app's name, its label, or a window's title. */
export function sensitiveApp(targetApp?: string): boolean {
  const all = (targetApp ?? "")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .split(/\s+[-–—|·]\s+/)
    .map((p) => p.replace(/^\(\d+\+?\)\s*/, "").trim())
    .filter(Boolean);
  const parts = all.filter((p) => !BROWSER.test(p));
  const paged = parts.length < all.length || BROWSER.test((targetApp ?? "").split(":")[0]!.trim());
  return parts.some((p, i) => (i === parts.length - 1 && SENSITIVE.test(p)) || sensitiveSite(p) || NAME_ALONE.test(p)
    || p.split(/\s*:\s+/).some((x) => nameLike(x) && (OWN_NAME.test(x) || (paged && MAYBE_NAME.test(x)))));
}

/** Whether an address is a bank's, a wallet's or a health site's: "netbanking.hdfcbank.com", "chase.com". */
function sensitiveSite(address: string): boolean {
  const host = address.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split(/[/?#:\s]/)[0]!.replace(/^www\./i, "");
  // A bank's name runs into the word in its address: "hdfcbank".
  return IS_HOST.test(host) && SENSITIVE.test(host.replace(/bank(?=[.-])/gi, " bank"));
}

/** True when nothing off the screen, and not even their own prior text,
 *  should ride with this request. */
export function screenIsOffLimits(opts: { targetApp?: string; privateField?: boolean }): boolean {
  return !!opts.privateField || sensitiveApp(opts.targetApp);
}
