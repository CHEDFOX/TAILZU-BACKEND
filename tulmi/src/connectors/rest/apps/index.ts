/**
 * Every API app's spec, by catalog id. One file per family of vendors.
 */
import type { ApiSpec } from "../spec.js";
import { GOOGLE } from "./google.js";
import { MICROSOFT } from "./microsoft.js";
import { SOCIAL } from "./social.js";
import { WORK } from "./work.js";

const ALL: ApiSpec[] = [...MICROSOFT, ...GOOGLE, ...SOCIAL, ...WORK];

export const API_SPECS: Readonly<Record<string, ApiSpec>> = Object.freeze(Object.fromEntries(ALL.map((s) => [s.id, s])));
