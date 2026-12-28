# Where fixed word rules still decide

X0 Bot has models that decide what to do. This is the list of places where a fixed rule about words (a pattern, a word list, a fixed app or
dish) decides instead, or changes what the model decided. Read on 28 December across the server, the desktop app and the phone app.

**How to read it.** *Before*: the rule answers and no model sees the message. *Overrides*: the model decided, and the rule changes it.
Every example marked ✓ was run through the real function for this list. The others were run or read by a helper and not run again.
None of it is a run of the whole app with a real model.

## Already changed

| Where | What it was | Now |
|---|---|---|
| Ask on the computer | every "order …" went to Amazon's search | the model writes `ORDER` (docs/sites.md) |
| Ask on the computer | "they did not order it" was told to the model when the rules and the brain disagreed | the model settles it |

## Safety that lets something through

| Where | What happens | Fix |
|---|---|---|
| `agent/risk.ts:110`, desktop `run/risk.js:191` | Words wholly in a non-Latin script count as asking to send. "इसे मत भेजो" (don't send this) and "हाय" (hi) press Send with no question ✓ | Ask, unless the words are known to ask for it |
| `oracle/run.ts:157` | A full birth date and place in a message replaces the person's own saved details, a daughter's included | Settle whose it is, and ask before replacing |

## The switch

`desktop.route.brain` is `false` in `experience/appKnobsData.ts:1792` ✓. Off, the desktop's word lists decide whether words are typed, sent to Ask,
or given to a bot ("I want to order a pizza" is typed). On, the model decides and the lists are what is left when it is late. The live
console can hold another value than the code does.

## Should be the model's

### Talk (before any model)
| Where | Decides | Gets wrong |
|---|---|---|
| `sites/history/ask.ts:319`, from `botsTalk.ts:554` | this is an order: a card | "Book dinner with Rahul on Friday", "Send Priya the cake recipe", "Get me a new password" ✓ |
| `routines/words.ts:189`, from `botsShell.ts:255` | "every …" is a routine | "My back hurts every morning", "The gym is closed every Sunday"; misses "Every 2 hours check my mail" ✓ |
| `botsBots/pictureAsk.ts:21` | make a picture (costs money) | "What colour should I paint my bedroom?", "Draw the curtains at 7pm" ✓ |
| `botsBots/makeAsk.ts:39` | make a song or a film (costs money) | "Make a list of workout music", "Create a reminder to shoot the reel tomorrow" ✓ |
| `botsBots/makeAsk.ts:60` | the next message changes the last picture | "Write a poem for my wife", "Add milk to my shopping list" ✓ |
| `computer/intent.ts:156` | a job for their computer | "Find someone to fix the crack on my laptop" |
| `meet/ask.ts:13` | join a call | misses "Record this lecture" |

Talk's bot already has a tool for orders, routines, pictures and computer jobs, so these can step back without losing anything. The cost
is one model call on those messages. `orderTool.ts:227` has to change with the first: the model's order is turned back into a sentence and
read by the same rules, which refuse "toy train".

### The brain's answer, changed after it (`askDecide/index.ts`)
| Line | Changes | On words like |
|---|---|---|
| 388 | talk into sending a message | "I hate it when people send long emails" |
| 389 | talk into a computer job | "I paid way too much for that coffee" |
| 391 | a routine into a one-off | "Every 2 hours check my mail" |
| 305, 384 | a computer job into a bot's | "Update my schedule in Canva" |
| `depth.ts:74` | an easy question to the slow, strong model | "Mujhe chai chahiye" ✓ |

### Connected apps
Rules pick the app and the tool, and the model sees only what they left (`connectors/intent.ts`, `router.ts:110`; `router.ts` asks no model).
| Where | Decides | Gets wrong |
|---|---|---|
| `intent.ts:474` | "nearest" is Maps | "Find the nearest free slot on my calendar" ✓ |
| `intent.ts:483` | "order" is Amazon (phone) | "Order me an uber to the airport" ✓ |
| `intent.ts:493` | "play" is YouTube | "Play the voicemail from mom" ✓ |
| `intent.ts:521` | "what did X say" is meeting notes | "What did the client say in the last email" |
| `intent.ts:587` | "cancel it" is the calendar | "Cancel it", after anything |
| `intent.ts:675` | the app for each job | "Message my team that I am late" is WhatsApp |
| `bots/apps.ts:50` | which apps a bot in Talk gets | "What is the status of the launch" gets none |

One change softens all of these: always name the other connected apps to the model, and call the rule's pick a guess.

### Ask
| Where | Decides | Gets wrong |
|---|---|---|
| `agent/intent.ts` | show or do, for the whole run | "Is it possible to make this bigger", "How about some music" can do nothing ✓ |
| desktop `resolver.js:286` | a label on the screen answers at once, no model | "Find flights" rings a label |
| `agent/lines.ts` | an answer that "gives up" or "sends them off" goes back | on purpose, once a step |

### Dictation and voice
| Where | Decides | Gets wrong |
|---|---|---|
| `pipeline/commands.ts:52` | the last words are an instruction, and are cut | "Talk to the client tomorrow. Keep it professional" loses its end ✓ |
| `KeyboardViewController.swift:2443`, `TulmiKeyboardService.kt:1307` | a short message that looks like a refusal is dropped | "Sorry, I didn't hear you, I was in the shower." |
| `pipeline/stt/sanitize.ts:33` | goodbyes are noise | "It was lovely having you over. See you next time." |
| `pipeline/compose.ts:43` | too big to write | "Write a story for my daughter about a dragon" |
| `meet/words.ts:72` | which orders the meeting bot hears | misses "X0 write that down" |
| desktop `voiceAnswer.js:8` | a spoken yes or no | "ha ha" is a yes; "yes but make it shorter" is nothing |
| desktop `frontApp.js:115` | a private window, by a word in its title | "Wallet for men - Amazon.in" |

### Xode, Chamen
| Where | Decides | Gets wrong |
|---|---|---|
| `code/newproject/spec.ts:193` | the framework | "I do not want to use React" is React; "rust removal shop" is Rust |
| `code/brain/classify.ts:150` | the kind of job, at 0.7 sure with no model | "Explain button does nothing when tapped" is a question ✓ |
| `code/brain/classify.ts:181` | the strong model, by a word | "Change the colour of the checkout button" is high risk ✓ |
| `routes/bots/botsXode.ts:60` | a mockup first | "Keep the current design, just fix the prices" |
| `code/agent/phases.ts:1307` | the reply to a paused job | "No problem, go ahead and push it" stops it |
| `code/flow/triage.ts:60` | the reply's language | Spanish is answered in English |
| `oracle/people.ts:144` | a capital after "for" is a person | "Is this a good year for Bitcoin?" is refused |

### Fixed picks
Dishes by the hour (`sites/history/plan.ts:325`, Talk only now), amazon.in and +91 for everybody (`handoffs/links.ts`), "India" in every
product search (`history/kinds.ts:104`). Use their country, and the model's pick.

## Should stay fixed
Paying, buying, deleting and sending to people always ask; which sites may open by themselves; private windows and passwords; who a message
goes to; no computer job from words the person did not say; exact buttons and commands. Rules that only stand in when the model is down.

## Not read through
Nudj's plan box, most of `bots/service.ts` and `run.ts`, live calls and rooms, meeting notes, most of the desktop's `ask.js` and `main.js`, the
phone's voice screens, `code/safety` and most of `cinema`. They were searched for word rules, not read line by line.
