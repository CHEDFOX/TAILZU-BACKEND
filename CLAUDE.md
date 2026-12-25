# Rules for working here

## Prompts are principles

Everything a model is told in this repository sets principles, and the model follows them. It is never taught by explaining or by cases:
there is always one more case, so a prompt made of them only grows.

- A prompt is three things: who it is (one line), its principles, and the form of its answer. Nothing else.
- A principle is one imperative line of at most 120 characters. No example, no sample wording to copy, no list of cases, no reason why.
- The form is what the parser reads: fields, values, limits, units. How to do the work is a principle, not part of the form.
- A fact (about the app, the person, the screen) comes with the call or is looked up. It is not written into a prompt.
- When a model gets a case wrong, do not add the case. Find the principle that should have covered it and make that line better, or add
  one line that covers the whole kind. Put the case in `tulmi/evals/`, where it tests the principle.
- Never let a prompt grow to fix something code can check. Check it in code.

Where they go: a line several prompts need is in `tulmi/src/principles/library.ts`; a prompt is a role in `roles.ts` (its own lines are
`craft`, the form is `contract`); a prompt that cannot be a role is laid out with `layOut()` from `rule.ts`. Tool descriptions follow the
same rule. In the oracle worker they are `*_PRINCIPLES` in `server/`; its `app/` and `server/reply.py` are Plutto's, copied, and change there.
How it all fits: `docs/principles.md`.

Tests keep it: `principles.test.ts` (roles, their size), `ask-notes.test.ts` (Ask's notes), `prompt-rule.test.ts` (every source file of the
server and the mail worker), `oracle-worker/tests/test_principles.py`. When one fails, shorten the prompt. Do not raise its number or add an
exception.
