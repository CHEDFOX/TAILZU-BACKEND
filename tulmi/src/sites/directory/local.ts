/**
 * WHERE A GLOBAL SITE STARTS IN EACH COUNTRY. Most global shops keep one site per country on the same address, under a path
 * ("ikea.com/in/en/", "apple.com/uk/"). Opening the bare address lands a person on the US or a "choose your country" page;
 * this table opens their own country's site at once.
 *
 * WHAT IS LISTED. Only addresses that answered 200 for that country, on the site's own host (checked by fetching each one).
 * A country a site sends to another company host (nike.in, nike.com.br) is left out: the sign-in browser keeps to the
 * site's own host, so those open the bare address and the site moves them itself. A country or a site not listed here
 * opens the entry's own `signIn`.
 */
const low = (cc: string): string => cc.toLowerCase();
/** Apple, Samsung, Dell and HP call Great Britain "uk". */
const uk = (cc: string): string => (cc === "GB" ? "uk" : low(cc));
const only = (list: string): Set<string> => new Set(list.split(" "));

/** IKEA's language per country where English is not offered first. */
const IKEA_LANG: Record<string, string> = { DE: "de", FR: "fr", ES: "es", IT: "it", NL: "nl", JP: "ja", MX: "es" };
/** The countries every row below was checked in. */
const CHECKED = only("IN GB DE FR AE SA AU CA SG JP BR MX NL ES IT ZA US");

interface Local {
  /** The countries the address was checked in. */
  in: Set<string>;
  at: (cc: string) => string;
}

const LOCAL: Record<string, Local> = {
  ikea: { in: only("IN GB DE FR AE SA AU CA SG JP MX NL ES IT US"), at: (cc) => `https://www.ikea.com/${low(cc)}/${IKEA_LANG[cc] ?? "en"}/` },
  apple: { in: CHECKED, at: (cc) => (cc === "US" ? "https://www.apple.com/" : `https://www.apple.com/${uk(cc)}/`) },
  samsung: { in: CHECKED, at: (cc) => `https://www.samsung.com/${uk(cc)}/` },
  fedex: { in: CHECKED, at: (cc) => `https://www.fedex.com/en-${low(cc)}/home.html` },
  ups: { in: CHECKED, at: (cc) => `https://www.ups.com/${low(cc)}/en/Home.page` },
  dell: { in: CHECKED, at: (cc) => `https://www.dell.com/en-${uk(cc)}/` },
  hp: { in: only("IN GB SA AU CA SG ZA US"), at: (cc) => `https://www.hp.com/${cc === "GB" ? "gb" : low(cc)}-en/home.html` },
  lenovo: { in: only("IN GB AE SA AU CA SG ZA US"), at: (cc) => `https://www.lenovo.com/${low(cc)}/en/` },
  nike: { in: only("GB DE FR AU CA SG JP MX NL ES IT ZA US"), at: (cc) => (cc === "US" ? "https://www.nike.com/" : `https://www.nike.com/${low(cc)}/`) },
};

/** The address a site starts at in a country, or undefined when the table has none (the entry's own `signIn` then). */
export function localStart(id: string, country?: string): string | undefined {
  const cc = country?.toUpperCase();
  const l = cc ? LOCAL[id] : undefined;
  return l && cc && l.in.has(cc) ? l.at(cc) : undefined;
}

/** The sites and countries listed, for the tests. */
export const LOCAL_STARTS: ReadonlyArray<[string, string, string]> = Object.entries(LOCAL)
  .flatMap(([id, l]) => [...l.in].map((cc) => [id, cc, l.at(cc)] as [string, string, string]));
