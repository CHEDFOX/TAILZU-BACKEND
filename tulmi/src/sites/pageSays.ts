/**
 * WHAT A SITE'S FRONT PAGE SAYS OF THE SITE, read off the page and no model asked (docs/sites.md "Nothing there to add").
 *
 *   nothingIn(page)        there is no site here to use: the address is for sale, the site is not open yet, or nobody has put one there
 *   wallIn(page)           the page is a check for people ("Just a moment…", "Access denied") or an error: it says nothing of the site behind it
 *   speaksOfSignIn(html)   a sign-in or an account is spoken of anywhere in it, its scripts too, whatever the page shows
 *   wordsOf(html)          the words a person would read
 *
 * A PAGE OF A REAL SITE SAYS THESE THINGS TOO, of other things: a shop's "coming soon", an estate agent's "for sale", a host's own page about
 * parked domains. So each counts only on a page with next to nothing else on it, or where it can mean only the one thing.
 */
import { ownName } from "./ownName.js";

/** `sale` the address is for sale or parked; `soon` not open yet; `bare` no site has been put there. */
export type Nothing = "sale" | "soon" | "bare";
export interface FrontPage { site: string; url: string; status: number; html: string }

export const wordsOf = (html: string): string => html
  .replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
  .replace(/&(?:nbsp|#160);/g, " ").replace(/&amp;/g, "&").replace(/&#(?:39|x27);|&rsquo;/g, "'").replace(/\s+/g, " ").trim();
const titleOf = (html: string): string => wordsOf(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "");

/** Where addresses are bought and sold, and where parked ones are kept. */
const SELLERS = /(?:^|\.)(?:sedo|sedoparking|dan|afternic|hugedomains|undeveloped|domainmarket|brandbucket|squadhelp|atom|buydomains|parkingcrew|bodis|above|dynadot|epik|uniregistry|namebright|domainagents|perfectdomain|saw|parklogic|forsale\.godaddy)\.(?:com|net)$/;
/** Said by nobody but whoever is selling the address, or keeping it. */
const FOR_SALE = /\b(?:buy|get|own|purchase|acquire) this domain\b|\b(?:this|the) (?:premium )?(?:domain|web ?address)(?: name)?(?: [a-z0-9-]+(?:\.[a-z0-9-]+)+)? (?:is|may be|might be) (?:available )?(?:for|on) sale\b|\bdomain(?: name)? (?:is )?for sale\b|\b(?:make|submit) an offer (?:on|for) this domain\b|\binquire about this domain\b|\bthis domain (?:name )?(?:is|has been) (?:parked|registered,? but|recently registered)\b|\bparked free, courtesy of\b|\bdomain(?: name)? (?:has )?expired\b|\bthis (?:web ?page|site) is parked\b/i;
const PARKED_BY = /sedoparking\.com|parkingcrew\.net|\bbodis\.com|data-adblockkey=|parklogic\.com|window\.park\s*=|["']\/lander["']/i;
const SOON = /\b(?:coming|launching|opening|arriving) (?:very )?soon\b|\bunder (?:construction|development)\b|\bwebsite is (?:being built|on its way)\b|\bwe(?:'re| are) (?:building|working on) (?:something|our (?:new )?(?:web)?site)\b|\bfuture home of\b|\blaunching (?:in )?20\d\d\b/i;
/** What a computer or a host shows where nobody has put a site. */
const BARE = /\bwelcome to nginx\b|\bapache2? (?:\w+ )?default page\b|^it works!?$|\biis windows server\b|\bindex of \/|\bdefault web ?site page\b|\bthere isn'?t a github pages site here\b|\bno such app\b|\bdeployment_?not_?found\b|\bthis shop is (?:currently )?unavailable\b|\b(?:this )?account (?:has been )?suspended\b|\bno web ?site (?:is )?configured\b|\bsite not (?:found|installed|published)\b|\bwebsite (?:has )?expired\b|\btest page for the\b|\bplaceholder page\b|\bjust another wordpress site\b.{0,300}\bhello world\b/i;

export function nothingIn(p: FrontPage): Nothing | undefined {
  let host = ""; try { host = new URL(p.url).hostname.toLowerCase(); } catch { /* the site's own then */ }
  // Taken from the address to one of the places addresses are sold.
  if (host && ownName(host) !== ownName(p.site) && SELLERS.test(host)) return "sale";
  const title = titleOf(p.html), words = wordsOf(p.html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, " ")), both = `${title} ${words}`.trim();
  const itself = new RegExp(`${p.site.replace(/\./g, "\\.")} (?:is|may be) (?:up )?(?:for|on) sale`, "i");
  if (words.length < 2_500 && (FOR_SALE.test(both) || itself.test(both) || (words.length < 400 && PARKED_BY.test(p.html)))) return "sale";
  if (words.length < 1_200 && (BARE.test(both) || BARE.test(words))) return "bare";
  if (p.status < 400 && words.length < 700 && SOON.test(both)) return "soon";
  return undefined;
}

export const wallIn = (p: { title: string; text: string; url?: string }): boolean => /went-?wrong|\/(?:error|captcha|challenge|blocked|sorry|unavailable|maintenance)(?:[/?.]|$)/i.test(p.url ?? "") || p.text.length < 1_500
  && /something went wrong|error occurred|(?:couldn['’]t|could not|failed to) load|service unavailable|try again later|(?:bad gateway|internal server error|page not found)|we(?:['’]re| are) sorry|under maintenance|just a moment|attention required|access (?:to this page (?:has been )?)?(?:is )?denied|(?:verify|confirm|prove)(?:ing)? (?:that )?you(?:'re| are) (?:a |not a )?(?:human|robot)|are you (?:a )?(?:human|robot)|not a robot|unusual (?:traffic|activity)|request (?:was |has been )?(?:blocked|rejected)|you (?:have been|are|were) blocked|pardon our interruption|security (?:check|verification)|press (?:and|&) hold|enable (?:javascript|cookies)|not available in your (?:country|region|location)|\b403\b|forbidden|temporarily unavailable|too many requests/i.test(`${p.title} ${p.text}`);

/** Loose on purpose: it only ever keeps us from saying that a site has no sign-in. */
export const speaksOfSignIn = (html: string): boolean =>
  /log[-_ ]?in(?!g|e\b)|(?<![a-z])sign[-_ ]?in(?!g|[a-z]{3})|\bmy[-_ ]?account|\/accounts?\b|\boauth|\botp\b|anmelden|einloggen|connexion|se connecter|iniciar sesi|mi cuenta|minha conta|entrar\b|accedi\b|inloggen|aanmelden|logg inn|logga in|войти|кабинет|кабінет|авториза|로그인|ログイン|登录|登入|登錄|[會会][員员]|회원|เข้าสู่ระบบ|สมาชิก|تسجيل الدخول|लॉग ?इन/i.test(html);
