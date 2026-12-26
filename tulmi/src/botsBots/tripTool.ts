/**
 * NOMAZ KEEPS THE TRIP FROM A CHAT. Its page says it keeps the trip in one place, and nothing said to it could put one there: a plan made in
 * Xobe left the page asking where they were going.
 *
 *   trip_save     the trip they are planning, kept or added to: where, when, who, its main places, things to pack
 *   tripDigest    the kept trip in a few lines, for the bot's turn (bots/run.ts)
 *
 * It only adds and fills in. Taking things off, the stays compared and ending a trip are the page's, by the person.
 */
import { goLink } from "../bots/cards.js";
import type { ToolDef } from "../code/brain/types.js";
import type { Trip, Trips } from "./trips.js";

const LIST = 12;
const s = (description: string) => ({ type: "string", description });
const list = (description: string) => ({ type: "array", items: { type: "string" }, maxItems: LIST, description });

export const TRIP_TOOL: ToolDef = {
  name: "trip_save",
  description: "Keep the trip they are planning on its page, or add to the one kept: where, when, who with, main places, things to pack. Call it when they are planning a trip of their own or ask to add or pack something; not for a passing question about a place.",
  parameters: {
    type: "object", additionalProperties: false, properties: {
      place: s("Where to: Goa. Leave out to add to the kept trip."), when: s("Their dates, as said: 12-15 Jan."), who: s("Who is going."),
      places: list("Main places on it."), packing: list("Things to pack."),
    },
  },
};

export type TripPort = Pick<Trips, "current" | "create" | "change" | "addSpot" | "pack">;

const str = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const strs = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map(str).filter(Boolean))].slice(0, LIST) : []);
const fold = (v: string): string => v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** "Goa" and "Goa, India" are one trip. */
const samePlace = (a: string, b: string): boolean => { const x = ` ${fold(a)} `, y = ` ${fold(b)} `; return x.includes(y) || y.includes(x); };

export async function runTripSave(trips: TripPort, userId: string, a: Record<string, unknown>): Promise<{ content: string; ok: boolean; link?: { label: string; url: string } }> {
  const place = str(a.place), when = str(a.when), who = str(a.who), places = strs(a.places), packing = strs(a.packing);
  const had = await trips.current(userId);
  if (!had && !place) return { content: "No trip is kept yet. Ask where they are going, then call this with place.", ok: false };
  let trip: Trip;
  const isNew = !had || (!!place && !samePlace(place, had.place));
  if (isNew) trip = await trips.create(userId, { place, when, who });
  else trip = when || who ? await trips.change(userId, had.id, { ...(when ? { when } : {}), ...(who ? { who } : {}) }) : had;
  // Each on its own: a list that is full, or a line it already has, does not lose the rest.
  const missed: string[] = [];
  const add = async (words: string, run: () => Promise<Trip>) => { try { trip = await run(); } catch (err) { missed.push(`${words}: ${(err as Error)?.message ?? "not added"}`); } };
  for (const p of places) await add(p, () => trips.addSpot(userId, trip.id, p));
  const packed = new Set(trip.packing.map((x) => fold(x.text)));
  for (const p of packing) if (!packed.has(fold(p))) await add(p, () => trips.pack(userId, trip.id, p));
  return {
    content: `${isNew ? "Kept as their trip" : "Added to their trip"}: ${tripLine(trip)}${missed.length ? ` Not added: ${missed.join("; ")}` : ""} It is on their trip page (its button is under your answer).`,
    ok: true, link: goLink("trip", `Trip to ${trip.place}`.slice(0, 80), { ...(trip.when ? { line: trip.when } : {}) }),
  };
}

function tripLine(t: Trip): string {
  const left = t.packing.filter((p) => !p.done).map((p) => p.text);
  return [
    [t.place, t.when, t.who ? `with ${t.who}` : ""].filter(Boolean).join(", "),
    t.spots.length ? `Places: ${t.spots.join("; ")}` : "",
    t.stays.length ? `Stays being compared: ${t.stays.slice(0, 5).map((x) => x.name).join("; ")}` : "",
    t.packing.length ? `Packed ${t.packing.length - left.length} of ${t.packing.length}${left.length ? `, still to pack: ${left.slice(0, 15).join(", ")}` : ""}` : "",
  ].filter(Boolean).join(". ") + ".";
}

export async function tripDigest(trips: Pick<Trips, "current">, userId: string): Promise<string | null> {
  const t = await trips.current(userId);
  return t ? `The trip kept on their trip page: ${tripLine(t)}` : null;
}
