/**
 * Every API app's spec, by catalog id. One file per vendor.
 */
import type { ApiSpec } from "../spec.js";

const ALL: ApiSpec[] = [];

export const API_SPECS: Readonly<Record<string, ApiSpec>> = Object.freeze(Object.fromEntries(ALL.map((s) => [s.id, s])));
