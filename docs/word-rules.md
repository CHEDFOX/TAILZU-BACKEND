# Fixed word rules: what was found, and what is so now

X0 Bot has models that decide what to do. On 28 December the server, the desktop app and the phone app were read for places where a fixed
rule about words (a pattern, a word list, a fixed app or dish) decided instead, or changed what the model decided. The owner's call:
"we don't need hardcoded rules - the smart routing and models should handle the things in the most efficient way". They were taken out the
same day. This is the list, with what replaced each.

**The rule now.** What a person means is read by a model, and by one that is being asked anyway: a field in an answer that already runs, not a
new call. Where nothing had read the message, one small call does. A word rule may stand in only when no model can be asked, is late, or for an exact button or command. It may make a safety check
stricter, never looser.

## What decides now

| Pipeline | Who reads the message | Extra calls |
|---|---|---|
| Talk | the router (`bots/door.ts`): the bot, the first step, the apps, the road, all in one answer (docs/talk-door.md 6q) | none; an order or a routine costs one call where it cost three |
| The one key, voice chat | the brain (docs/ask-decide.md); its answer stands, with a routine's schedule in it | none |
| Ask | the brain's reading for show or do; the planner for the rest (docs/sites.md) | none |
| Elsewhere (`/v1/ask`) | the small model reads each message once (docs/front-door.md) | one tiny one, on messages the rules used to be sure of |
| Connected apps | the router names the apps; the rule's pick is told as a guess with the others named beside it | none |
| Dictation | the writer gets every word and says which were for it, and whether what it wrote is a piece they asked for | none |
| Meeting bot | its brain reads any line with its name in it and may say "not to me" | one, for a line that only mentions it |
| Xode | the framework, a mockup first, the reply's language: calls that ran already. The kind of job, what a new project still needs asked, and a typed reply to a paused job: one small one each (docs/code-brain.md, docs/code-flow.md, docs/code-agent.md) | up to one tiny one at each of those three; a tap is free |
| Chamen | one tiny call reads who the question is about and whose birth details it gives (docs/oracle.md) | one tiny one a question, none when "@" names the person |

## Safety: what let something through, closed

| Where | What happened | Now |
|---|---|---|
| `agent/risk.ts`, desktop `run/risk.js` | Words wholly in another alphabet counted as asking to send: "इसे मत भेजो" (don't send this) pressed Send | The brain's own `do: "send"` for those very words is the yes, in any language. Words no rule can read, or with a "don't" in them, ask first |
| `oracle/run.ts` | A birth date and place in a message replaced the person's own saved details, a daughter's included | Whose it is is settled, and saved details are not replaced without asking (docs/oracle.md) |

## The switches

Apps already installed read `desktop.route.brain`, which stays `false`: those builds hold a whole dictation until the stop while they ask. A
build from after this reads `desktop.route.decide` (`true`) and asks at the first pause (`desktop.route.brainEarly`). The live console can hold
other values than the code does.

## What was found

Every example marked ✓ was run through the real function that day. File lines are from before the change.

### Talk (before any model)
| Where | Decided | Got wrong |
|---|---|---|
| `sites/history/ask.ts:319`, from `botsTalk.ts:554` | this is an order: a card | "Book dinner with Rahul on Friday", "Send Priya the cake recipe", "Get me a new password" ✓ |
| `routines/words.ts:189`, from `botsShell.ts:255` | "every …" is a routine | "My back hurts every morning", "The gym is closed every Sunday"; misses "Every 2 hours check my mail" ✓ |
| `botsBots/pictureAsk.ts:21` | make a picture (costs money) | "What colour should I paint my bedroom?", "Draw the curtains at 7pm" ✓ |
| `botsBots/makeAsk.ts:39` | make a song or a film (costs money) | "Make a list of workout music", "Create a reminder to shoot the reel tomorrow" ✓ |
| `botsBots/makeAsk.ts:60` | the next message changes the last picture | "Write a poem for my wife", "Add milk to my shopping list" ✓ |
| `computer/intent.ts:156` | a job for their computer | "Find someone to fix the crack on my laptop" |
| `meet/ask.ts:13` | join a call | misses "Record this lecture" |

These are read now only when no model can be asked (`bots/act.ts ruleAct`). An order goes to its planner in fields, not as a sentence read again.

### The brain's answer, changed after it (`askDecide/index.ts`)
| Line | Changes | On words like |
|---|---|---|
| 388 | talk into sending a message | "I hate it when people send long emails" |
| 389 | talk into a computer job | "I paid way too much for that coffee" |
| 391 | a routine into a one-off | "Every 2 hours check my mail" |
| 305, 384 | a computer job into a bot's | "Update my schedule in Canva" |
| `depth.ts:74` | an easy question to the slow, strong model | "Mujhe chai chahiye" ✓ |

### Connected apps
Rules picked the app and the tool, and the model saw only what they left (`connectors/intent.ts`, `router.ts`).
| Where | Decided | Got wrong |
|---|---|---|
| `intent.ts:474` | "nearest" is Maps | "Find the nearest free slot on my calendar" ✓ |
| `intent.ts:483` | "order" is Amazon (phone) | "Order me an uber to the airport" ✓ |
| `intent.ts:493` | "play" is YouTube | "Play the voicemail from mom" ✓ |
| `intent.ts:521` | "what did X say" is meeting notes | "What did the client say in the last email" |
| `intent.ts:587` | "cancel it" is the calendar | "Cancel it", after anything |
| `intent.ts:675` | the app for each job | "Message my team that I am late" is WhatsApp |
| `bots/apps.ts:50` | which apps a bot in Talk gets | "What is the status of the launch" gets none |

Now the rule's pick is told as a guess, the other connected apps are always named, and one that is only named is loaded when it is reached for.

### Ask
| Where | Decided | Got wrong |
|---|---|---|
| `agent/intent.ts` | show or do, for the whole run | "Is it possible to make this bigger", "How about some music" can do nothing ✓ |
| desktop `resolver.js:286` | a label on the screen answers at once, no model | "Find flights" rings a label |
| `agent/lines.ts` | an answer that "gives up" or "sends them off" goes back | on purpose, once a step |

### Dictation and voice
| Where | Decided | Got wrong |
|---|---|---|
| `pipeline/commands.ts:52` | the last words are an instruction, and are cut | "Talk to the client tomorrow. Keep it professional" loses its end ✓ |
| `KeyboardViewController.swift:2443`, `TulmiKeyboardService.kt:1307` | a short message that looks like a refusal is dropped | "Sorry, I didn't hear you, I was in the shower." |
| `pipeline/stt/sanitize.ts:33` | goodbyes are noise | "It was lovely having you over. See you next time." |
| `pipeline/compose.ts:43` | too big to write | "Write a story for my daughter about a dragon" |
| `meet/words.ts:72` | which orders the meeting bot hears | misses "X0 write that down" |
| desktop `voiceAnswer.js:8` | a spoken yes or no | "ha ha" is a yes; "yes but make it shorter" is nothing |
| desktop `frontApp.js:115` | a private window, by a word in its title | "Wallet for men - Amazon.in" |

### Xode, Chamen
| Where | Decided | Got wrong |
|---|---|---|
| `code/newproject/spec.ts:193` | the framework | "I do not want to use React" is React; "rust removal shop" is Rust |
| `code/brain/classify.ts:150` | the kind of job, at 0.7 sure with no model | "Explain button does nothing when tapped" is a question ✓ |
| `code/brain/classify.ts:181` | the strong model, by a word | "Change the colour of the checkout button" is high risk ✓ |
| `routes/bots/botsXode.ts:60` | a mockup first | "Keep the current design, just fix the prices" |
| `code/agent/phases.ts:1307` | the reply to a paused job | "No problem, go ahead and push it" stops it |
| `code/flow/triage.ts:60` | the reply's language | Spanish is answered in English |
| `oracle/people.ts:144` | a capital after "for" is a person | "Is this a good year for Bitcoin?" is refused |

## Left as they are

* **Safety.** Paying, buying, deleting and sending to people always ask; which sites may open by themselves; private windows and passwords (now
  told by whose window it is, not by a word in its title); who a message goes to; no computer job from words the person did not say.
* **Exact buttons and commands**: a card's own label, "/" and "@", "X0, stop" in a meeting, a tapped "make it shorter".
* **When no model can be asked, or it is late.** The old rules answer then, so an order card or a routine still opens.
* **What only adds a note** and takes nothing away: `connectors/device.ts` FILES_ASK, `abilities/list.ts asksAbilities`.
* **`agent/lines.ts`**: an answer that gives up or sends the person off goes back to the model once a step.

## Not done

* **Fixed country picks**: amazon.in and +91 for everybody (`handoffs/links.ts`), "India" in every product search (`history/kinds.ts`). They need the
  person's country, which is a choice about the product and not about words.
* **Dishes by the hour** (`sites/history/plan.ts`), when the person named none and nothing is known of them. Talk only.
* **Not read line by line**: live calls and rooms, meeting notes, the phone's voice screens, `code/safety`, most of `cinema`. They were searched for word
  rules.
* **The keyboards on phones** keep their own check for a refusal until they are updated. The server sends them three narrow patterns until then.
* **None of this has been run with a real model.** Every path was run with stand-ins.
