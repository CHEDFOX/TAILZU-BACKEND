/**
 * The writing "brain": OpenRouter chat calls that
 *  - assist()        : write what was said or typed (voice + typing), prompt
 *                      from ./assistPrompt.ts
 *  - draftReply()    : draft a reply from screen content + intent, prompt from
 *                      ../prompts.ts (shared/prompts/reply.*.md)
 *  - the Training and portrait writers
 *
 * The model is CLEANUP_MODEL (config.ts). Each writer is a file of its own in
 * ./writing/; this module is their one way in.
 */
export { stripFenceTags } from "./assistPrompt.js";
export { LLM_TONES } from "./tonePrompts.js";
export { type WriterExtras } from "./writing/writerRequest.js";
export { assist } from "./writing/assist.js";
export { draftReply } from "./writing/draft.js";
export { editSelection } from "./writing/edit.js";
export { answerAbout } from "./writing/answer.js";
export { refineVariants } from "./writing/variants.js";
export { updateStylePortrait, portraitFromUsage, portraitFromTranscript, inferStyle } from "./writing/portrait.js";
export { type ConverseTurn, spokenLanguage, converseTurn } from "./writing/converse.js";
