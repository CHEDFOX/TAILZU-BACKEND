/**
 * WHICH COUNTRY'S SITES TO OFFER FIRST (docs/sites.md "The directory"), from what the asking device already says about itself
 * on every screen fetch: its language tag ("en-IN", "hi-IN", "pt-BR") and its UTC offset. No address is looked up, nothing is
 * asked of the person, and nothing is kept: it only orders a list, and a wrong guess costs a scroll.
 *
 *   countryOf({ locale, tzOffsetMinutes, chosen?, phoneCountry? })   an ISO 3166 code ("IN"), or undefined when nothing says
 *   countryOfPhone("+91…")                   the country of the account's phone number
 *
 * The language tag decides, except where it is the stock "en-US" a window or a phone ships with (Electron's navigator.language
 * says en-US on most Indian laptops) and the clock is plainly somewhere else: then the clock's country, where one offset is one
 * country to all intents (India's +5:30 is shared only with Sri Lanka). A tag with no country ("en") is the clock's alone.
 */

/** Offsets (minutes east of UTC) that are, for these lists, one country. Shared offsets (+1:00, +8:00…) say nothing. */
const ONE_COUNTRY_CLOCKS: Readonly<Record<number, string>> = {
  330: "IN", 345: "NP", 300: "PK", 360: "BD", 240: "AE", 180: "SA", 420: "ID", 570: "AU", 600: "AU", 630: "AU", 660: "AU",
  [-180]: "BR",
};

/** Offsets a US device can have (Hawaii to the east coast, summer and winter): a US tag on one of these is believed. */
const US_CLOCKS = new Set([-600, -540, -480, -420, -360, -300, -240]);

/** The country in a language tag, upper case: "en-IN" → "IN", "zh-Hant-TW" → "TW", "en" → undefined. */
export function countryOfLocale(locale: string | undefined): string | undefined {
  if (!locale) return undefined;
  const parts = String(locale).replace(/_/g, "-").split("-").slice(1);
  const region = parts.find((p) => /^[a-z]{2}$/i.test(p));
  return region ? region.toUpperCase() : undefined;
}

/**
 * Offsets no other country of these lists keeps (India's +5:30, Nepal's +5:45): a device on one of them is there, whatever its
 * language says. An Indian phone set to English (UK) says "en-GB", and was offered British sites.
 */
const SURE_CLOCKS: Readonly<Record<number, string>> = { 330: "IN", 345: "NP" };

/**
 * The person's country, most certain first: the one they CHOSE (the sites page's country, kept on the account); the country of the
 * account's phone number (`phoneCountry`, countryOfPhone); a clock only one country keeps; then the language tag and the clock as
 * below. Undefined when nothing says.
 */
export function countryOf(o: { locale?: string; tzOffsetMinutes?: number; chosen?: string; phoneCountry?: string }): string | undefined {
  const chosen = countryParam(o.chosen);
  if (chosen) return chosen;
  const byPhone = countryParam(o.phoneCountry);
  if (byPhone) return byPhone;
  const tagged = countryOfLocale(o.locale);
  const tz = typeof o.tzOffsetMinutes === "number" ? o.tzOffsetMinutes : undefined;
  const sure = tz !== undefined ? SURE_CLOCKS[tz] : undefined;
  if (sure) return sure;
  const clock = tz !== undefined ? ONE_COUNTRY_CLOCKS[tz] : undefined;
  if (tagged === "US" && tz !== undefined && !US_CLOCKS.has(tz)) return clock ?? undefined;
  return tagged ?? clock;
}

/**
 * Calling codes to countries, for the countries the directory has sites of. Longest prefix first; codes several countries share
 * (+1: the US, Canada and the Caribbean; +7: Russia and Kazakhstan) say nothing, and the device decides.
 */
const CALLING: ReadonlyArray<[string, string]> = ([
  ["91", "IN"], ["44", "GB"], ["61", "AU"], ["64", "NZ"], ["49", "DE"], ["33", "FR"], ["34", "ES"], ["39", "IT"], ["31", "NL"],
  ["32", "BE"], ["41", "CH"], ["43", "AT"], ["45", "DK"], ["46", "SE"], ["47", "NO"], ["48", "PL"], ["351", "PT"], ["353", "IE"],
  ["358", "FI"], ["30", "GR"], ["420", "CZ"], ["36", "HU"], ["40", "RO"], ["380", "UA"], ["90", "TR"], ["972", "IL"], ["971", "AE"],
  ["966", "SA"], ["974", "QA"], ["965", "KW"], ["973", "BH"], ["968", "OM"], ["962", "JO"], ["961", "LB"], ["20", "EG"], ["212", "MA"],
  ["213", "DZ"], ["216", "TN"], ["964", "IQ"], ["27", "ZA"], ["234", "NG"], ["254", "KE"], ["233", "GH"], ["255", "TZ"], ["256", "UG"],
  ["251", "ET"], ["92", "PK"], ["880", "BD"], ["94", "LK"], ["977", "NP"], ["65", "SG"], ["60", "MY"], ["62", "ID"], ["63", "PH"],
  ["66", "TH"], ["84", "VN"], ["81", "JP"], ["82", "KR"], ["86", "CN"], ["852", "HK"], ["886", "TW"], ["55", "BR"], ["52", "MX"],
  ["54", "AR"], ["56", "CL"], ["57", "CO"], ["51", "PE"], ["598", "UY"], ["593", "EC"], ["58", "VE"], ["506", "CR"], ["507", "PA"],
] as Array<[string, string]>).sort((a, b) => b[0].length - a[0].length);

/** The country of a phone number in international form ("+91 98…" → "IN"), or undefined. Only the code is read; nothing is kept. */
export function countryOfPhone(phone: string | undefined | null): string | undefined {
  const digits = String(phone ?? "").replace(/[^\d+]/g, "").replace(/^00/, "+").replace(/^\+/, "");
  if (digits.length < 8) return undefined;
  return CALLING.find(([code]) => digits.startsWith(code))?.[1];
}

/** A country code from a request (`?cc=IN`), or undefined: two letters, nothing else. */
export function countryParam(v: unknown): string | undefined {
  const s = typeof v === "string" ? v.trim() : "";
  return /^[a-z]{2}$/i.test(s) ? s.toUpperCase() : undefined;
}
