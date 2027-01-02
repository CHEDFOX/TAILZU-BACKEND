/**
 * THE SERVER'S SIDE OF THE SEAMS (ports.ts): THE REAL CONNECTORS, FILES, ARTIFACT CORE AND CODE BOT, HANDED TO THE BOTS PLATFORM.
 *
 *   botPorts({ connectors, media, artifacts, code, call, gateway }) -> BotPorts
 *
 * Nothing here is new behaviour: the connected apps are connectors/ (the same permission tiers), the files are media/ (read once, searched by
 * chunk), the artifacts are artifacts/ (the same checks), the web is code/webTools.ts, and a question about a person's project is Xode's own
 * chat (code/chat), read-only, on the cheap tier, as the front door asks it. Only server.ts imports this file, so the platform itself stays light.
 *
 * In front of the connected apps sit Tailzu's own calendar and to-dos ("calendar", "tasks": src/calendar/bots.ts), always on, so a bot
 * given them (Nudj is) reads and writes the person's own days, with or without connected apps switched on.
 */
import { officePort } from "../office/tool.js";
import type { Artifacts } from "../artifacts/index.js";
import { lingoWords } from "../lingo/tool.js";
import { SAY_PAISE } from "../lingo/road.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { CodeChat } from "../code/chat/index.js";
import type { Code } from "../code/index.js";
import type { ProjectDeps } from "../code/projects.js";
import type { CodeProject } from "../code/store.js";
import type { CallFn } from "../code/work/model.js";
import type { Connectors } from "../connectors/index.js";
import type { MediaService } from "../media/service.js";
import { mediaHandler } from "../media/attach.js";
import { linkMedia } from "../media/fromLink.js";
import { calendar, withOwnDays } from "../calendar/index.js";
import { connectorsPort, type BotPorts, type BotSites, type CodeAsk, type PicturePort } from "./ports.js";
import { everyday } from "../everyday/index.js";
import { discover } from "../discover/server.js";
import { bookService, type Book } from "../book/index.js";
import { getConfig } from "../config.js";
import { cinemaService } from "../cinema/service.js";
import { planEase } from "../botsBots/planEase.js";
import { planTalk } from "../botsBots/planTalk.js";
import { Trips } from "../botsBots/trips.js";
import { voiceOf } from "../personality/voice.js";

export interface WireOptions {
  connectors?: Connectors | null;
  media?: MediaService | null;
  artifacts?: Artifacts | null;
  code?: Code | null;
  call?: CallFn;
  gateway?: GatewayDeps;
  /** The person's book (src/book), when the server already built it to share with its routes; else built here (null while BOOK is off). */
  book?: Book | null;
  /** The person's signed-in sites, built after the bots (server.ts): asked for at each run. */
  sites?: () => BotSites | null;
  /** The picture engine, built after the bots (server.ts): asked for at each run. */
  pictures?: () => PicturePort | null;
  makes?: BotPorts["makes"];
  makeTarget?: BotPorts["makeTarget"];
  recipes?: BotPorts["recipes"];
}

/** A question about a person's project, answered by Xode's chat: the cheap tier, a short answer, nothing kept. Null while Xode or its brain is off. */
function codeAskPort(code: Code | null | undefined, o: Pick<WireOptions, "call" | "gateway"> = {}): CodeAsk | null {
  if (!code?.github || !code.brain) return null;
  const projects: ProjectDeps = { store: code.store, github: code.github, approvals: code.approvals, oauth: code.oauth };
  const chat = new CodeChat({
    projects, brain: code.brain, ...(o.call ? { call: o.call } : {}), ...(o.gateway ? { gateway: o.gateway } : {}),
    ...(code.copies ? { copies: code.copies, fillCopy: (userId: string, project: CodeProject) => code.brain!.keepCopy(userId, project) } : {}),
  });
  return async (a) => {
    const r = await chat.answer({ userId: a.userId, projectId: a.projectId, question: a.question, tier: "cheap", length: "medium", diagram: false, maxPaise: a.maxPaise, ...(a.signal ? { signal: a.signal } : {}) });
    return { text: r.text, paise: r.paise };
  };
}

export function botPorts(o: WireOptions): BotPorts {
  return {
    connectors: withOwnDays(o.connectors ? connectorsPort(o.connectors) : null, calendar()),
    media: o.media ?? null,
    artifacts: o.artifacts ?? null,
    code: codeAskPort(o.code, o),
    // Flights, hotels, currency and weather, live and free, with no sign-in of the person's (src/everyday).
    everyday: everyday(),
    // Places worth going (src/discover): our own written catalogue, and a card built from the web for a place
    // nobody has written yet. The model is handed in so a build can fill its slots.
    discover: discover({ ...(o.call ? { call: o.call } : {}), ...(o.gateway ? { gateway: o.gateway } : {}) }),
    // Babbl's own: writing down a word somebody reached for, mid-conversation. buildTools gives it to Babbl alone.
    lingo: lingoWords(undefined, (userId) => ({ userId, budget: { maxPaise: SAY_PAISE }, ...(o.call ? { call: o.call } : {}), ...(o.gateway ? { gateway: o.gateway } : {}) })),
    // A link to a video, a sound, a picture or a file, read through read_page. Without the media service a link's file is not read (and
    // that is said), and what a video site says of a video still is.
    links: linkMedia({ handler: o.media ? mediaHandler(o.media) : null, ...(o.call ? { call: o.call } : {}), ...(o.gateway ? { gateway: o.gateway } : {}) }),
    // Word, Excel and PowerPoint files, kept with the person's own files.
    office: officePort(o.media),
    // The person's book (src/book): handed to a built-in bot on its owner's own turn only (run.ts decides), never to a made bot or an API caller.
    book: o.book !== undefined ? o.book : getConfig().BOOK ? bookService() : null,
    // What a built-in's own page does, for the same ask made in a chat: Nudj's box, Nomaz's trip, Kutt's idea card, and the voice
    // Keylessbord writes in.
    plan: planTalk(planEase),
    trips: new Trips(),
    voice: voiceOf,
    idea: async (userId, turns) => {
      const p = await cinemaService()?.proposal(userId, turns);
      return p && p.kind !== "picture" ? { kind: p.kind, concept: p.concept, seconds: p.seconds, aspect: p.aspect } : null;
    },
    ...(o.sites ? { sites: o.sites } : {}),
    ...(o.pictures ? { pictures: o.pictures } : {}),
    ...(o.makes ? { makes: o.makes } : {}), ...(o.makeTarget ? { makeTarget: o.makeTarget } : {}), ...(o.recipes ? { recipes: o.recipes } : {}),
  };
}
