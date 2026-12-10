/** HOW ONE DIRECTORY ENTRY IS WRITTEN (src/sites/directory.ts says what it promises). */
import type { SiteEntry } from "../catalog.js";

/**
 * What a site is for, as a row says it. Each is read as a kind of site by catalog.ts categoryOf: the first twelve are
 * sites/known.ts's kinds by name; Insurance is finance, Utilities bills; the rest (streaming, government, health, jobs,
 * property, cars, gaming, news, apps, home services) are "other" to orders and research, and only words to the search.
 */
export type DirectoryCategory =
  | "Food" | "Grocery" | "Shopping" | "Fashion" | "Pharmacy" | "Travel" | "Stays" | "Tickets" | "Parcels"
  | "Bills" | "Finance" | "Learning" | "Streaming"
  | "Utilities" | "Insurance" | "Government" | "Health" | "Jobs" | "Property" | "Cars" | "Gaming" | "News" | "Apps" | "Home services";

export const DIRECTORY_CATEGORIES: readonly DirectoryCategory[] = [
  "Food", "Grocery", "Shopping", "Fashion", "Pharmacy", "Travel", "Stays", "Tickets", "Parcels", "Bills", "Finance", "Learning", "Streaming",
  "Utilities", "Insurance", "Government", "Health", "Jobs", "Property", "Cars", "Gaming", "News", "Apps", "Home services",
];

export interface Row {
  aliases?: string[];
  /** Countries an everywhere site is not open in, or sends to another company's address (Temu and AliExpress in India). */
  notIn?: string[];
  keywords?: string[];
  signIn?: string;
  orders?: string;
  search?: string;
}

/** One entry. The front page is the start unless `signIn` says otherwise; aliases always hold the name itself, lower-cased. */
export function e(id: string, name: string, host: string, category: DirectoryCategory, regions: string[], rank: number, o: Row = {}): SiteEntry {
  const own = name.toLowerCase();
  const aliases = [...new Set([own, ...(o.aliases ?? []).map((a) => a.toLowerCase())])];
  return {
    id, name, host, category, regions, rank, aliases,
    signIn: o.signIn ?? `https://www.${host}/`,
    ...(o.keywords?.length ? { keywords: o.keywords } : {}),
    ...(o.notIn?.length ? { notIn: o.notIn } : {}),
    ...(o.orders ? { orders: o.orders } : {}),
    ...(o.search ? { search: o.search } : {}),
  };
}

/** Everywhere. */
export const ALL = ["*"];
