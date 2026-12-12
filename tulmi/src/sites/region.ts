/**
 * WHICH COUNTRY'S SITES TO OFFER FIRST (docs/sites.md "The directory"), from what the asking device already says about itself
 * on every screen fetch: its language tag ("en-IN", "hi-IN", "pt-BR") and its UTC offset. No address is looked up, nothing is
 * asked of the person, and nothing is kept: it only orders a list, and a wrong guess costs a scroll.
 *
 *   countryOf({ locale, tzOffsetMinutes })   an ISO 3166 code ("IN"), or undefined when neither says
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

export function countryOf(o: { locale?: string; tzOffsetMinutes?: number }): string | undefined {
  const tagged = countryOfLocale(o.locale);
  const tz = typeof o.tzOffsetMinutes === "number" ? o.tzOffsetMinutes : undefined;
  const clock = tz !== undefined ? ONE_COUNTRY_CLOCKS[tz] : undefined;
  if (tagged === "US" && tz !== undefined && !US_CLOCKS.has(tz)) return clock ?? undefined;
  return tagged ?? clock;
}

/** A country code from a request (`?cc=IN`), or undefined: two letters, nothing else. */
export function countryParam(v: unknown): string | undefined {
  const s = typeof v === "string" ? v.trim() : "";
  return /^[a-z]{2}$/i.test(s) ? s.toUpperCase() : undefined;
}
