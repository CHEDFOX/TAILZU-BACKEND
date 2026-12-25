/** Which format a catalog is in, by its name. Null: one this cannot write, whose strings are translated and handed back instead (tool.ts `texts`). */
import type { Format } from "../units.js";
import { android } from "./android.js";
import { gettext } from "./gettext.js";
import { apple, properties } from "./lines.js";
import { objects } from "./objects.js";
import { xcstrings } from "./xcstrings.js";
import { yaml } from "./yaml.js";

export function formatOf(path: string): Format | null {
  if (/\/values[^/]*\/[^/]+\.xml$/i.test(`/${path}`)) return android;
  if (/\.(?:json|jsonc|json5|arb|[cm]?[jt]s)$/i.test(path)) return objects;
  if (/\.ya?ml$/i.test(path)) return yaml;
  if (/\.pot?$/i.test(path)) return gettext;
  if (/\.strings$/i.test(path)) return apple;
  if (/\.properties$/i.test(path)) return properties;
  if (/\.xcstrings$/i.test(path)) return xcstrings;
  return null;
}
