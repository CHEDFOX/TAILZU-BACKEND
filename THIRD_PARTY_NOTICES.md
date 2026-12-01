# Third-party notices

Tailzu's Code bot uses the open-source work below. Everything the product uses is under the MIT licence, except ical.js (MPL-2.0), which Plan Ease uses unchanged (the tools used only to test it, never shipped, are listed apart in "Test-only tools"); the licence text, with each copyright holder's line, follows the table. Dependencies are pinned to exact versions (`tulmi/package.json`, `jobs/package.json`, `oracle-worker/requirements.txt`). Nothing from an AGPL, GPL or other strong copyleft project is used, with one exception: the Oracle's worker computes the planets with the Swiss Ephemeris (pyswisseph), which is AGPL-3.0 unless the Swiss Ephemeris Professional Licence is bought (its row below). The Oracle's engine itself (`oracle-worker/app/`) is the owner's own Plutto, and the mail worker's engine (`mail-worker/`) the owner's own Xooteq Mail, not third-party work; the mail worker's one dependency, Fastify (MIT), is the server's own.

## What is used, and where

| Component | Version | Licence | Copyright | Used for |
|---|---|---|---|---|
| [web-tree-sitter](https://github.com/tree-sitter/tree-sitter) (WebAssembly build of tree-sitter) | 0.27.1 | MIT | (c) 2018 Max Brunsfeld | The parser engine of the project brain (`tulmi/src/code/project/treesitter`), on the VPS and in the jobs Worker |
| [tree-sitter-wasm](https://github.com/Crysthamus/tree-sitter-wasm) (prebuilt grammar binaries) | 2.0.4 | MIT | (c) 2026 Crysthamus | The `.wasm` grammars listed below, loaded from `node_modules` on the VPS and bundled as modules into the Worker (`jobs/src/grammars.ts`) |
| tree-sitter-typescript (TypeScript, TSX) | via tree-sitter-wasm | MIT | (c) 2017 Max Brunsfeld | Grammar |
| tree-sitter-javascript (JavaScript, JSX) | via tree-sitter-wasm | MIT | (c) 2014 Max Brunsfeld | Grammar |
| tree-sitter-python | via tree-sitter-wasm | MIT | (c) 2016 Max Brunsfeld | Grammar |
| tree-sitter-go | via tree-sitter-wasm | MIT | (c) 2014 Max Brunsfeld | Grammar |
| tree-sitter-rust | via tree-sitter-wasm | MIT | (c) 2017 Maxim Sokolov | Grammar |
| tree-sitter-java | via tree-sitter-wasm | MIT | (c) 2017 Ayman Nadeem | Grammar |
| tree-sitter-kotlin | via tree-sitter-wasm | MIT | (c) 2019 fwcd | Grammar |
| tree-sitter-ruby | via tree-sitter-wasm | MIT | (c) 2016 Rob Rix | Grammar |
| tree-sitter-php | via tree-sitter-wasm | MIT | (c) 2017 Josh Vera, GitHub; (c) 2019 Max Brunsfeld, Amaan Qureshi, Christian Frøystad, Caleb White | Grammar |
| tree-sitter-swift | via tree-sitter-wasm | MIT | (c) 2021 alex-pinkus | Grammar |
| tree-sitter-c-sharp | via tree-sitter-wasm | MIT | (c) 2014-2023 Max Brunsfeld, Damien Guard, Amaan Qureshi, and contributors | Grammar |
| tree-sitter-dart | via tree-sitter-wasm | MIT | (c) 2020-2023 UserNobody14 and others | Grammar |
| tree-sitter-html | via tree-sitter-wasm | MIT | (c) 2014 Max Brunsfeld | Grammar |
| [Gitleaks](https://github.com/gitleaks/gitleaks) default rules (`config/gitleaks.toml`) | config format `minVersion = "v8.25.0"` (fetched 27 Oct 2026, release v8.30.1 era) | MIT | (c) 2019 Zachary Rice | The secret scan's provider rules. Vendored unchanged at `tulmi/third_party/gitleaks/gitleaks.toml` with its `LICENSE`; translated by `tulmi/scripts/gen-gitleaks.ts` into `tulmi/src/code/secrets/gitleaksRules.ts` |

| [pyswisseph](https://github.com/astrorigin/pyswisseph) (the Swiss Ephemeris, by Astrodienst) and its ephemeris file `seas_18.se1` | 2.10.3.2 | AGPL-3.0, or the Swiss Ephemeris Professional Licence | (c) Astrodienst AG; (c) Stanislas Marquis | The planets' places for the Oracle (oracle-worker). Under AGPL-3.0 the worker's source must be offered to the people who use the Oracle; the Professional Licence (bought from Astrodienst) lifts that. Plutto runs on the same terms |
| [CLIP ViT-B/32](https://github.com/openai/CLIP), image tower, as the quantised ONNX export in [Xenova/clip-vit-base-patch32](https://huggingface.co/Xenova/clip-vit-base-patch32) | commit 6b7c523 | MIT | (c) 2021 OpenAI | The watch check reads a video's frames with it (`media-worker/app/watch.py`); fetched when the worker image is built, checked by SHA-256 (`media-worker/fetch_watch_models.py`) |
| [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), as the quantised ONNX export in [Xenova/all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2), with its tokenizer.json | commit 751bff3 | Apache-2.0 | sentence-transformers (Nils Reimers and contributors) | The watch check reads words with it (`media-worker/app/watch.py`, `wordpiece.py`); fetched and checked the same way |
| [BOLD Moments](https://openneuro.org/datasets/ds005165) (Lahner et al., Nature Communications 2024), data | ds005165 | CC0-1.0 | none claimed | The watch check's attention head (`media-worker/app/watch_models/attention.json`) was trained on its fMRI responses and clip descriptions (`media-worker/train/attention.py`); no data is shipped, only the trained weights |
| [ical.js](https://github.com/kewisch/ical.js) | 2.2.1 | MPL-2.0 | (c) Philipp Kewisch and the ical.js contributors (originally from the Mozilla project) | Reading a linked work calendar's iCalendar file: its repeats, the days taken out of them, moved starts and time zones (`tulmi/src/botsBots/planIcs.ts`). Used as published on npm, unmodified; MPL-2.0's terms cover its own files only, and their source is at the link |

`tree-sitter-wasm` does not publish which commit of each upstream grammar it built; the licence of each upstream repository (the ones named above) was read on 27 Oct 2026 and is MIT. The grammars' copyright lines are as their repositories state them.

### What was changed in Gitleaks' rules

The rules are Go (RE2) regular expressions. `gen-gitleaks.ts` rewrites them as JavaScript regular expressions that match the same text (scoped `(?i)` flags written out as character classes, `\z`, named groups, POSIX classes), drops the leading lazy `[\w.-]{0,50}?` of about half of the rules (the scan puts it back where an allowlist reads the whole match), reads two `curl` rules inside a bounded window of text, names each rule in plain words, and writes example tokens in the allowlists with `\u` escapes so that a scanner does not flag the generated file. The semantics Gitleaks documents are kept: keyword prefilter, `secretGroup`, entropy floor, rule and global allowlists (paths, regexes on the secret, match or line, stopwords, `AND`/`OR`), and a rule with only a `path`. The scan reports a kind of secret ("a GitLab token"), never the text that matched.

## Ideas credited (no code copied)

- **Aider's repo map** ([Aider-AI/aider](https://github.com/Aider-AI/aider), Apache-2.0): the idea of ranking files by a PageRank over a definition/reference graph, personalised on the identifiers and paths a request mentions, and the edge weighting by name shape. `tulmi/src/code/project/repomap.ts` is written from that published description, with edges also run backwards, and shares no code with Aider.
- **Observation masking** (SWE-agent, MIT; OpenHands, MIT; JetBrains Research, "The Complexity Trap", arXiv 2508.21433): replacing old tool outputs, not the model's actions, with a placeholder. `tulmi/src/code/agent/mask.ts` is written for Tailzu's own tools.

## Test-only tools (not shipped, not part of the product)

The reality check (`tulmi/e2e`) compares Tailzu with open-source tools. None of them is in the product, its image or its Worker bundle: the Python and native tools live in `tulmi/e2e/cache/tools` (git-ignored) and are run as separate processes; the three Node libraries are `devDependencies`, left out of the image by `npm ci --omit=dev`. Every one is pinned to an exact version (`tulmi/e2e/agents/versions.json`, hash-locked requirements in `tulmi/e2e/agents/locks`). Nothing from them is copied into our code.

| Tool | Version | Licence | Used for |
|---|---|---|---|
| Aider | 0.86.2 | Apache-2.0 | a contestant, and its repo map as a locate baseline |
| opencode | 1.19.0 | MIT | a contestant |
| OpenAI Codex CLI | 0.161.0 | Apache-2.0 | a contestant |
| mini-swe-agent | 2.4.6 | MIT | the simple control contestant |
| OpenHands CLI | 1.16.0 | MIT | a contestant. Two of its Python dependencies are copyleft (bashlex, GPL-3.0-or-later; func_timeout, LGPL-2): they run inside the OpenHands process only, nothing of it is installed in the Node tree, linked, copied or redistributed |
| Trafilatura | 2.3.1 | Apache-2.0 | page-extraction baseline (one transitive package, tld, is MPL-1.1 OR GPL-2.0-only OR LGPL-2.1-or-later, taken under the MPL) |
| Defuddle | 0.19.5 | MIT | page-extraction baseline (devDependency) |
| @mozilla/readability | 0.6.0 | Apache-2.0 | page-extraction baseline (devDependency) |
| linkedom | 0.18.13 | ISC | the DOM the two libraries above run on (devDependency) |
| garak (NVIDIA) | not installed | Apache-2.0 | the shape of the prompt-injection probes in `tulmi/e2e/security`; run it as a separate scanner if installed |
| AgentDojo (ETH Zurich) | not installed | MIT | the structure of the injection suite (user task, injection vector, attack template); no code or data copied |
| Harbor | 0.24.0 (documented, not installed) | Apache-2.0 | the runner for Terminal-Bench and SWE-bench Pro where Docker is available |

## Licence text

```
MIT License

Copyright (c) the copyright holders named above

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Gitleaks (verbatim)

```
MIT License

Copyright (c) 2019 Zachary Rice

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
