/** A message to a model without the person's time at its end (clock/now.ts withNow), for a test that is about the rest of it. */
export const withoutNow = (user: string): string => user.replace(/\s*Now: [A-Z][a-z]+day \d{1,2} [A-Z][a-z]+ \d{4}, \d\d:\d\d \(UTC[^\n]*\)\.\s*$/, "");
