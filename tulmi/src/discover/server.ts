/**
 * THE SERVER'S SIDE OF THE CATALOGUE: the real geocoder, the real researcher, the real photographs.
 *
 *   discover({ call, gateway }) -> Discover      what bots/wire.ts hands to ports.discover
 *
 * src/discover knows nothing about any of these. It declares what it needs (builder.ts BuilderDeps) and this file
 * is the only place the three are named:
 *
 *   resolve   src/places — the same geocoder Nudj uses for travel times, so a place resolves once for the
 *             whole server and "hampi" cannot become two cards
 *   research  src/web/research through code/webTools — several pages read and an answer that CITES them; those
 *             citations become the card's sources, which is why the model is never asked for its own
 *   photos    Wikimedia Commons under a free licence (photos.ts)
 *
 * A builder is made per person, because the researcher's limits and budget are theirs. Each is held to BUILD_PAISE
 * for everything together: reading the pages and filling the slots.
 *
 * All three are optional at runtime. No geocoder set, no model, Commons off — a build comes back as words the bot
 * can say, and the written catalogue keeps working regardless.
 */
import { callModel, type GatewayDeps } from "../code/brain/gateway.js";
import { makeWebTools } from "../code/webTools.js";
import type { CallFn } from "../code/work/model.js";
import { places } from "../places/index.js";
import { readPage } from "../web/reader.js";
import { search, searchEnvFromConfig } from "../web/search/engine.js";
import { builder, sourcesFrom, type Found } from "./builder.js";
import { corridor } from "./corridor.js";
import { experiences } from "./experiences.js";
import { journey } from "./journey.js";
import { store as makeStore } from "./store.js";
import { Discover } from "./index.js";
import { photosFromConfig } from "./photos.js";

/** One build: the pages read and the slots filled, together. A card costs this once, ever, per place. */
const BUILD_PAISE = 400;
/** Enough pages to disagree with each other, not enough to write an essay. */
const DEPTH = "quick" as const;
/** Reading half a dozen threads and pulling the points out of them. Cheaper than a card: no geocoder, no slots. */
const FELT_PAISE = 240;
/** One leg of a journey: the threads about that road, and the places pulled out of them. */
const LEG_PAISE = 200;

const slugOf = (label: string): string =>
  label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

export interface DiscoverServerOptions {
  call?: CallFn;
  gateway?: GatewayDeps;
}

/**
 * The catalogue, with the builder behind it. One instance for the server: the written places are static and the
 * built ones are in rows, so nothing here is per-request except the builder itself.
 */
export function discoverService(o: DiscoverServerOptions = {}): Discover {
  // One store for the service: the journey cache is shared between everybody, which is the whole point of it.
  const shared = makeStore();

  // The server's own caller unless a test hands one in. server.ts builds the ports without a model (the code bot
  // does the same and falls back inside CodeChat), and a catalogue that cannot build is a catalogue that quietly
  // never builds — so the default belongs here, not on the caller.
  const call: CallFn = o.call ?? callModel;
  const pics = photosFromConfig();

  /** A forum search scoped to the forums, with a plan of its own so a planner cannot send it back to the brochures. */
  const findOnForums = async (question: string, sites: readonly string[], limit: number) => {
    const out = await search(question, {
      limit,
      depth: "quick",
      env: searchEnvFromConfig(),
      plan: { intent: "general", queries: [question], sources: [], site: [...sites], freshness: "year", confidence: 1 },
    });
    return out.results.map((r) => ({
      title: r.title,
      url: r.url,
      ...(typeof r.published === "number" ? { published: r.published } : {}),
    }));
  };

  const readOne = async (url: string, maxChars: number) => {
    const page = await readPage(url, { maxChars, purpose: "user" }).catch(() => null);
    return page ? { url: page.finalUrl || page.url, text: page.text, at: page.fetchedAt } : null;
  };

  return new Discover({
    store: shared,
    // The app sends the name of an area; this is the only place it becomes a point (health-never.test.ts).
    async resolve(query) {
      const found = await places().place(query).catch(() => null);
      return found ? { name: found.label, where: found.label, at: { lat: found.lat, lon: found.lon } } : null;
    },
    makeBuilder: (userId: string) =>
      builder({
            userId,
            maxPaise: BUILD_PAISE,
            call,

            async resolve(query) {
              const found = await places().place(query);
              if (!found) return null;
              const label = found.label;
              const slug = slugOf(label);
              if (!slug) return null;
              const where = label;
              const resolved: Found = {
                slug,
                label,
                where,
                country: (found.country ?? "").toLowerCase(),
                at: { lat: found.lat, lon: found.lon },
              };
              return resolved;
            },

            async research(question) {
              const web = makeWebTools({
                userId,
                budget: { maxPaise: BUILD_PAISE },
                call,
                ...(o.gateway ? { gateway: o.gateway } : {}),
              });
              const out = await web.research(question, DEPTH);
              return { answer: out.answer, sources: sourcesFrom(out.sources) };
            },

        ...(pics
          ? {
              photos: (place: string, want: number) => pics.find(place, { want }),
            }
          : {}),
      }),

    // What people who actually went say (experiences.ts). The search is handed a plan of its own rather than
    // being asked to make one: the whole point is that these queries go to the forums and nowhere else, which a
    // planner optimising for the best page would undo. `freshness: "year"` biases the engine the same way the
    // staleness rule does afterwards — advice ages, and a thread from last season beats one from 2019.
    makeExperiences: (userId: string) =>
      experiences({
        call,
        userId,
        maxPaise: FELT_PAISE,
        find: findOnForums,
        read: readOne,
      }),

    // The journey: what is on each road, and what each place is like that month. Cached by where and when
    // (journey.ts), so the first person to ask about a corridor pays for it and everybody after does not.
    makeJourney: () => {
      const along = corridor({
        call,
        maxPaise: LEG_PAISE,
        find: findOnForums,
        read: readOne,
        // The geocoder decides where a name off a thread really is, and drops what is not a place at all.
        async resolve(query) {
          const found = await places().place(query).catch(() => null);
          return found ? { name: found.label, where: found.label, at: { lat: found.lat, lon: found.lon } } : null;
        },
      });
      const felt = experiences({ call, maxPaise: FELT_PAISE, find: findOnForums, read: readOne });
      return journey({
        store: shared,
        stops: (from, to, opts) => along.between(from, to, opts),
        async felt(place, opts) {
          const out = await felt.about(place, opts);
          return out.ok ? { points: out.points, conditions: out.conditions } : { points: [], conditions: null };
        },
      });
    },
  });
}

let one: Discover | null = null;

/** The server's catalogue, made once. */
export function discover(o: DiscoverServerOptions = {}): Discover {
  return (one ??= discoverService(o));
}
