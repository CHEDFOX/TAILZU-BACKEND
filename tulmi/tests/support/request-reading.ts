/**
 * WHAT THE SMALL MODEL MADE OF A REQUEST, for a test that scripts it (brain/classify.ts ModelClassification): Xode goes by this reading and not
 * by the words, so a test about a question, a risky change or a new project says that the model read it as one. A plain feature unless told otherwise.
 */
import type { ModelClassification } from "../../src/code/brain/classify.js";

export const readAs = (type: ModelClassification["type"], over: Partial<ModelClassification> = {}): ModelClassification => ({
  type, difficulty: "medium", risk: "low", needs: { web: false, exec: type !== "question", vision: false, indic: false }, language: "en", confidence: 0.9, signals: [], ...over,
});
