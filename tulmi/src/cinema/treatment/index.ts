/**
 * THE TREATMENT (docs/cinema-treatment.md): every creation is understood before it is made.
 *
 *   types.ts       Treatment, Depth, Kind
 *   craft.ts       the trades: a page for each discipline of picture, film and 3D, and what each kind's makers do well and badly
 *   understand.ts  depthFor (how much thinking a request gets), understand (the call), normalize, treatmentFrom
 *   tell.ts        what the makers, the eye and the person are each told from it
 */
export { CRAFTS, craftOf, craftsFor, TOOLS, type Craft } from "./craft.js";
export { EYE_FIELD, missedOf, tellEye, tellMaker, tellPerson, tellRetry, type PersonLine } from "./tell.js";
export { LIMITS, type Depth, type Hazard, type Kind, type Treatment } from "./types.js";
export { askText, callFor, depthFor, normalize, thinkerFor, TOKENS, treatmentFrom, understand, type AskFn, type Signals, type Thinker, type UnderstandAsk } from "./understand.js";
