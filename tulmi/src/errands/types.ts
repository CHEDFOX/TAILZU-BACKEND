/** WHAT A JOB DONE BY ITSELF IS MADE OF (docs/errands.md). */
import type { TurnDid } from "../botsBots/chat.js";
import type { Does } from "../connectors/background.js";

/**
 *   todo      not begun, or to be tried again (`notBefore`)
 *   doing     a run is on it
 *   asking    it set changes waiting for the person's yes (`cards`)
 *   needs     it cannot begin until the person signs in to a site or connects an app (`needs`: any one of them); it then goes on by itself.
 *             Or it is got ready to be done on a site on their phone (`phone`): one tap on its button, and it says itself how it went
 *   done      it answered (`result`); links the person has to finish themselves are in `opens`
 *   failed    it could not be done (`result` says why)
 *   declined  the person said no, or never answered
 *   unsure    it was interrupted after it began to change something: never done again by itself
 *   skipped   what it needed did not happen
 */
export type StepState = "todo" | "doing" | "asking" | "needs" | "done" | "failed" | "declined" | "unsure" | "skipped";

export interface Card { taskId: string; connector: string; preview: string; end?: "ok" | "failed" | "denied" | "expired"; /** One tap may say yes to it with others: it neither pays nor deletes. */ together?: true }
export interface Link { label: string; url: string }
export type OrderReady = Pick<TurnDid, "order" | "orderWait" | "research">;

export interface Step {
  id: string;
  title: string;
  /** The bot that does it, by slug. */
  bot: string;
  ask: string;
  /** The steps whose answers it is given. */
  after: string[];
  does: Does;
  /** Food or a thing to buy, as the planner understood it: its card is got ready (sites/history/orderTool.ts), and the last tap is theirs. */
  buys?: { kind: "food" | "shopping"; what?: string };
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
