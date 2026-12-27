/**
 * WHAT A CHAT IS CALLED, AND WHICH PROJECT A TASK MEANS.
 *
 * These are one file because they are one problem. A person who says "fix the login thing" into a bot, with nothing selected
 * and no folder to read, has given a task that must land on ONE project and ONE chat. The names are what make that possible:
 * they are not decoration, they are the list the reasoning picks from.
 *
 *   nameFor(...)    a short name for a chat: the repo, and what the chat is actually about
 *   whichProject()  which of the person's projects a task means, from free signals first and a model only if it must
 *
 * THE NAME. Short enough to read in a list, and it says the two things a person needs to tell one chat from another: the repo,
 * and the thing. "tailzu-backend · the login redirect". The repo half is a fact. The thing half is the first question, cut
 * down by `thingOf` with no model at all — the words that carry meaning, the rest dropped — and a model is asked for a better
 * one ONLY when the free version comes out empty or useless, once per chat, on the cheap tier. A name is never asked for
 * twice: once a chat has one it keeps it, because a name that moves is worse than a name that is dull.
 *
 * WHICH PROJECT. In the order that costs least:
 *
 *   1. the person SAID one            a repo's name or owner/name in the words, or a path that only one project has
 *   2. there is only one              nothing to choose between
 *   3. the chat they are in           a thread already belongs to a project
 *   4. the one they were just in      their newest chat, when the task carries no sign of another
 *   5. a model, once, on the cheap tier, shown only the projects' names and what they are
 *   6. ASK BACK                       two or three to choose from, in their own words. Never a guess that spends money
 *
 * The rule under all of it: A WRONG PROJECT IS WORSE THAN A QUESTION. Steps 1 to 4 are facts and cost nothing. Step 5 is a
 * guess and must say how sure it is; under `SURE_ENOUGH` it is not used. Step 6 is what the bot does rather than start a job
 * on the wrong repository — and asking is cheap, because the question is one the person can answer in one tap.
 */

/** The most a chat's name may be, so a list can show it whole. */
export const NAME_MAX = 48;


// --------------------------------------------------------------- the name













