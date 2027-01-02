/** WHAT A JOB DONE BY ITSELF IS MADE OF (docs/errands.md). */
import type { TurnDid } from "../botsBots/chat.js";
import type { PlacedFile } from "../code/given.js";
import type { Does } from "../connectors/background.js";

/**
 *   todo      not begun, or to be tried again (`notBefore`)
 *   doing     a run is on it
 *   making    a maker has it (makers.ts): a 3D model, a film, a song or Xode's work, looked at every few seconds while the rest goes on
 *   asking    it set changes waiting for the person's yes (`cards`)
 *   needs     it cannot begin until the person signs in to a site or connects an app (`needs`: any one of them); it then goes on by itself.
 *             Or it is got ready to be done on a site on their phone (`phone`): one tap on its button, and it says itself how it went
 *   done      it answered (`result`); links the person has to finish themselves are in `opens`
 *   failed    it could not be done (`result` says why)
 *   declined  the person said no, or never answered
 *   unsure    it was interrupted after it began to change something: never done again by itself
 *   skipped   what it needed did not happen
 */
export type StepState = "todo" | "doing" | "making" | "asking" | "needs" | "done" | "failed" | "declined" | "unsure" | "skipped";

export interface Card { taskId: string; connector: string; preview: string; end?: "ok" | "failed" | "denied" | "expired"; /** One tap may say yes to it with others: it neither pays nor deletes. */ together?: true }
export interface Link { label: string; url: string }
export type OrderReady = Pick<TurnDid, "order" | "orderWait" | "research">;

/** What a step can make (makers.ts): a thing with its own file or page, which the steps after it are given as it is. */
export const MAKES = ["picture", "model", "video", "song", "page", "code"] as const;
export type Makes = (typeof MAKES)[number];

/** A thing that was made: where it is kept, and how the chat draws it (botsBots/makeAsk.ts MAKE_REF). */
export interface Made {
  kind: Makes;
  id: string;
  /** A short name for its file, without an ending: "lamp". */
  name: string;
  /** What it shows, in a few words, for whoever is handed it. */
  about: string;
  ref?: string;
  /** A picture's own type, as a turn draws it. */
  type?: string;
  /** Where it is opened: a page, a pull request. */
  link?: Link;
}

/** A maker at work on a step: how it is found again, by any server. */
export interface Work {
  id: string;
  since: number;
  /** What it is doing, in its own words: "Building the shade, 2 of 5". */
  line?: string;
  ref?: string;
  /** Changes when there is more to see, so the card is drawn again. */
  mark?: string;
  /** It waits for the person, and says for what. */
  waits?: string;
  /** Xode's: the project and branch, the files put there, and whether it was sent back once for leaving one out. */
  on?: { project: string; branch: string; given: PlacedFile[]; again?: true };
  /** What had to be done another way, for the report. */
  notes?: string[];
  /** It is an earlier try, gone on with. */
  resumed?: true;
}

export interface Step {
  id: string;
  title: string;
  /** The bot that does it, by slug. */
  bot: string;
  /** That bot's name, for the card. */
  who?: string;
  ask: string;
  /** The steps whose answers it is given. */
  after: string[];
  does: Does;
  /** Food or a thing to buy, as the planner understood it: its card is got ready (sites/history/orderTool.ts), and the last tap is theirs. */
  buys?: { kind: "food" | "shopping"; what?: string };
  /** It makes a thing, by the one who makes such things; `bot` is then only whose work it is. */
  makes?: Makes;
  /** What the steps after it need of what it makes: told to its maker, so the parts fit. */
  gives?: string;
  /** Xode's: which of their projects it changes, or is asked about. */
  project?: string;
  work?: Work;
  /** Its maker's last try at it, which failed: the next one goes on from there when it can (makers.ts). */
  last?: Work;
  /** How many times they have had it tried again once the job was over. */
  asked?: number;
  made?: Made;
  /** Since when its maker was busy with something else. */
  queued?: number;
  /** Not before this time, when they said one. */
  at?: number;
  state: StepState;
  tries: number;
  /** After a try that failed: not before this. */
  notBefore?: number;
  /** Something was about to be changed when this was saved: from here it is never run again by itself. */
  began?: boolean;
  /** It was to change something and nothing was changed: `result` is what the bot said about it. */
  unchanged?: true;
  /** Got ready, and done only by their own tap (a payment, an order): what comes after it would be saying it happened. */
  tap?: true;
  /** It said it could not be done, but something had already gone through. */
  partly?: true;
  /** The run ended before the bot was through, after it had asked for a yes: the rest of the step was never got to. */
  cut?: true;
  /** A change it made besides the ones it asked about got no answer back, so it may have gone through. */
  unclear?: true;
  result?: string;
  /** What would let it go on (botsBots/needs.ts links), any one of them, and since when it waits. */
  needs?: Link[];
  needsAt?: number;
  /** The task it became on a site, done on their phone after one tap (sites/act): its id there. `needs` is its button. */
  phone?: string;
  /** The needs it already waited for: the same one is never asked for twice. */
  waited?: string[];
  /** An order got ready for them, as Talk's turn draws it (botsBots/chat.ts TurnDid). */
  order?: OrderReady;
  cards?: Card[];
  /** What the lead said to do another way (lead.ts), or "" for a step the lead added; how often it was given again. */
  hint?: string;
  redone?: number;
  /** The lead has read how it ended. */
  seen?: true;
  /** Refused for a reason no other way round it changes (their month is spent). */
  closed?: true;
  /** When they answered them. */
  heardAt?: number;
  opens?: Link[];
  images?: Array<{ id: string; type: string }>;
}

export interface Errand {
  id: string;
  userId: string;
  said: string;
  state: "working" | "done" | "stopped";
  title: string;
  /** What every part of it shares (names, look, tone, sizes), as the planner settled it: each maker is told the same. */
  brief?: string;
  tz: number;
  steps: Step[];
  budgetPaise: number;
  spentPaise: number;
  /** The cards the person has been asked about, so each is asked once. */
  asked: string[];
  /** Times the lead was asked about it. */
  reviews?: number;
  epoch: number;
  holder: string | null;
  heldUntil: number | null;
  nextAt: number;
  createdAt: number;
  updatedAt: number;
}

export const OVER: ReadonlySet<StepState> = new Set(["done", "failed", "declined", "unsure", "skipped"]);
export const STEPS_MAX = 6;
export const RESULT_KEPT = 4000;
