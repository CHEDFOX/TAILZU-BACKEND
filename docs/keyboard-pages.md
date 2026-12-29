# The phone keyboard's extra pages, and sliding

Three switches on Keylessbord's Keyboard page (`bots.keybot.settings`), all off until a person turns them on. They are saved with the
page's other choices (`tulmi/src/keybot/prefs.ts`, `keyboard.emoji`, `.hindi`, `.swipe`) and laid over the config
`GET /v1/keyboard/config` sends (`tulmi/src/keybot/keyboard.ts`). No app update is needed: the keyboard draws whatever tree it is sent.

| Switch | What it adds |
|---|---|
| **Emoji key** | 🙂 beside space opens a page of eight kinds, 32 in each. The row under them picks the kind, goes back (ABC) and deletes. |
| **Hindi keys** | अ beside 123 opens Hindi in its own letters. The keys are InScript, the layout India's standard keyboards print. ⇧ has the rest of each row, and one letter from it brings the first page back. Its 123 and #+= come back to Hindi. |
| **Slide to type** | `kb.swipe.enabled`: slide over a word's letters without lifting. Both keyboards had it built and nobody had it on. It matches a slide to a list of words, so it also sends more of them (`experience/keyboard/swipeWords.ts`). |

- The pages are trees (`tulmi/src/experience/keyboard/layers.ts`). Every page is a tools row and five key rows, like the rest: one frame height
  serves them all.
- The keys beside space take their width from space. With both emoji and Hindi on, @ gives way on the letters; it is still on 123.
- Hindi isn't autocorrected: both keyboards correct English letters only. Sliding is for English and Hinglish on the iPhone; on Android the
  phone's own dictionary can match Hindi too.
- A slide on the emoji page types nothing.
- **Not tried on a real phone yet.** The tests (`tulmi/tests/keyboard-layers.test.ts`) read the trees as the two keyboards do: which rows show, where
  each key leads, that every Hindi letter is there. How a slide feels, and how often it guesses right, only a phone can say.
