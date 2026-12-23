/** WHAT A JOB DONE BY ITSELF IS MADE OF (docs/errands.md). */
import type { Does } from "../connectors/background.js";

/**
 *   todo      not begun, or to be tried again (`notBefore`)
 *   doing     a run is on it
 *   asking    it set changes waiting for the person's yes (`cards`)
 *   done      it answered (`result`); links the person has to finish themselves are in `opens`
 *   failed    it could not be done (`result` says why)
 *   declined  the person said no, or never answered
 *   unsure    it was interrupted after it began to change something: never done again by itself
 *   skipped   what it needed did not happen
 */
export type StepState = "todo" | "doing" | "asking" | "done" | "failed" | "declined" | "unsure" | "skipped";

export interface Card { taskId: string; connector: string; preview: string; end?: "ok" | "failed" | "denied" | "expired"; /** One tap may say yes to it with others: it neither pays nor deletes. */ together?: true }
export interface Link { label: string; url: string }

export interface Step {
  id: string;
  title: string;
  /** The bot that does it, by slug. */
  bot: string;
  ask: string;
  /** The steps whose answers it is given. */
  after: string[];
  does: Does;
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
  result?: string;
  cards?: Card[];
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
