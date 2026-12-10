# The cinema routing table

This is the router's choices written out: for each kind of shot and each kind of picture, at each quality, which models it would try first, second and third, and what they cost. It is internal and never shown to a person (it names models and prices). Everything below this paragraph is generated: `cd tulmi && npx tsx scripts/cinema-routing.ts` prints it from the lists saved on 10 Dec 2026 (`tests/fixtures/openrouter-*-2026-12-10.json`), and `npx tsx scripts/cinema-routing.ts --live` from OpenRouter's public lists as they are today. The same shots are pinned in `tulmi/tests/cinema-routing.test.ts`, so a change to a score, a price or a rule shows up as a diff in review.

The table is the router with an empty book: it reads only the craft scores, never the record (`cinema/record.ts`, docs/cinema.md section 3), so it shows what a fresh server would do, and the record can only nudge a close call from here.

The lists were read on **2026-12-10**: 33 video models and 68 image models, of which 27 and 15 are judged by us and usable.

## Understudies

A model the maker says succeeds one we have judged, not yet judged by us: it carries its lead's scores, is marked down a little and never goes on before its lead while the lead can do the shot.

| Understudy | Stands behind | Live |
| --- | --- | --- |
| `black-forest-labs/flux-3-1-video` | `black-forest-labs/flux-3-video` | yes |
| `alibaba/happywan` | `alibaba/wan-3.0` | yes |
| `alibaba/happywan-prime` | `alibaba/wan-3.0-prime` | yes |
| `google/gemini-nano-banana-3` | `google/gemini-nano-banana-2.1` | yes |
| `black-forest-labs/flux-3-1-image` | `black-forest-labs/flux-3-image` | yes |
| `openai/gpt-image-2.6-sunburst` | `openai/gpt-image-2` | yes |

## Judged by us, not on the list that day

Video: `kwaivgi/kling-v3.0-pro`, `kwaivgi/kling-v3.0-std`, `kwaivgi/kling-video-o1`, `alibaba/wan-2.7`, `alibaba/wan-2.6`.

Pictures: none.

Each stays in our lists and is used again the day it returns.

## Films

The top three for each archetype shot (a 16:9 film) at each tier: score, dollars a second, and what it films at (shape, size, seconds).

| Shot | Tier | First | Second | Third |
| --- | --- | --- | --- | --- |
| a spoken close-up | draft | `google/gemini-omni-1.1-flash` 13.51 · $0.070/s · 16:9 720p 5s | `google/veo-3.1-lite` 12 · $0.050/s · 16:9 720p 6s | `bytedance/seedance-2.0-fast` 11.37 · $0.12/s · 16:9 720p 5s |
| a spoken close-up | standard | `google/gemini-omni-1.2-flash` 19.47 · $0.070/s · 16:9 720p 5s | `google/veo-3.1-fast` 17 · $0.10/s · 16:9 720p 6s | `bytedance/seedance-2.5-flash` 16.29 · $0.15/s · 16:9 720p 5s |
| a spoken close-up | premium | `google/veo-3.1` 20.4 · $0.40/s · 16:9 1080p 6s | `google/gemini-omni-1.2-flash` 19.88 · $0.10/s · 16:9 1080p 5s | `black-forest-labs/flux-3-video` 18.64 · $0.29/s · 16:9 1080p 5s |
| fast action, tracking, two people | draft | `minimax/hailuo-3-max` 13.8 · $0.080/s · 16:9 768p 5s | `bytedance/seedance-2.0-fast` 13.27 · $0.12/s · 16:9 720p 5s | `x-ai/grok-imagine-video-1.5-lite` 13.1 · $0.030/s · 16:9 720p 5s |
| fast action, tracking, two people | standard | `google/gemini-omni-1.2-flash` 17.97 · $0.070/s · 16:9 720p 5s | `bytedance/seedance-2.5-flash` 17.79 · $0.15/s · 16:9 720p 5s | `bytedance/seedance-2.0` 17.79 · $0.15/s · 16:9 720p 5s |
| fast action, tracking, two people | premium | `bytedance/seedance-2.5` 19.33 · $0.57/s · 16:9 1080p 5s | `google/veo-3.1` 19.3 · $0.20/s · 16:9 1080p 6s | `black-forest-labs/flux-3-video` 18.64 · $0.29/s · 16:9 1080p 5s |
| water physics, wide | draft | `minimax/hailuo-3-max` 9.47 · $0.080/s · 16:9 768p 5s | `minimax/hailuo-2.3` 7.82 · $0.082/s · 16:9 1080p 6s | `x-ai/grok-imagine-video-1.5-lite` 7.3 · $0.030/s · 16:9 720p 5s |
| water physics, wide | standard | `google/gemini-omni-1.2-flash` 11.43 · $0.070/s · 16:9 720p 5s | `minimax/hailuo-3` 11.41 · $0.13/s · 16:9 2K 5s | `alibaba/wan-3.0` 11.07 · $0.10/s · 16:9 720p 5s |
| water physics, wide | premium | `minimax/hailuo-3` 12.45 · $0.13/s · 16:9 2K 5s | `black-forest-labs/flux-3-video` 12.11 · $0.29/s · 16:9 1080p 5s | `google/veo-3.1` 12.07 · $0.40/s · 16:9 1080p 6s |
| a product orbit | draft | `minimax/hailuo-3-max` 7.23 · $0.080/s · 16:9 768p 5s | `x-ai/grok-imagine-video-1.5-lite` 7.2 · $0.030/s · 16:9 720p 5s | `heygen/heygen-video-1` 7.05 · $0.035/s · 16:9 768p 5s |
| a product orbit | standard | `google/gemini-omni-1.2-flash` 10.1 · $0.070/s · 16:9 720p 5s | `alibaba/wan-3.0` 9.73 · $0.10/s · 16:9 720p 5s | `alibaba/happyhorse-1.1` 9.65 · $0.099/s · 16:9 720p 5s |
| a product orbit | premium | `black-forest-labs/flux-3-video` 10.77 · $0.29/s · 16:9 1080p 5s | `google/veo-3.1` 10.63 · $0.20/s · 16:9 1080p 6s | `google/gemini-omni-1.2-flash` 10.52 · $0.10/s · 16:9 1080p 5s |
| words in frame | draft | `minimax/hailuo-3-max` 6.2 · $0.080/s · 16:9 768p 5s | `x-ai/grok-imagine-video-1.5-lite` 5.5 · $0.030/s · 16:9 720p 5s | `google/gemini-omni-1.1-flash` 5.41 · $0.070/s · 16:9 720p 5s |
| words in frame | standard | `minimax/hailuo-3` 8.24 · $0.13/s · 16:9 2K 5s | `google/gemini-omni-1.2-flash` 8.17 · $0.070/s · 16:9 720p 5s | `alibaba/wan-3.0` 7.8 · $0.10/s · 16:9 720p 5s |
| words in frame | premium | `black-forest-labs/flux-3-video` 9.84 · $0.29/s · 16:9 1080p 5s | `black-forest-labs/flux-3-1-video` 9.37 · $0.22/s · 16:9 1080p 5s | `minimax/hailuo-3` 9.28 · $0.13/s · 16:9 2K 5s |
| an animated-style medium shot | draft | `x-ai/grok-imagine-video-1.5-lite` 11 · $0.030/s · 16:9 720p 5s | `bytedance/seedance-2.0-fast` 9.94 · $0.12/s · 16:9 720p 5s | `heygen/heygen-video-1` 9.85 · $0.035/s · 16:9 768p 5s |
| an animated-style medium shot | standard | `bytedance/seedance-2.5-flash` 13.65 · $0.15/s · 16:9 720p 5s | `bytedance/seedance-2.0` 13.65 · $0.15/s · 16:9 720p 5s | `alibaba/wan-3.0` 13.47 · $0.10/s · 16:9 720p 5s |
| an animated-style medium shot | premium | `alibaba/happyhorse-1.1` 14.06 · $0.13/s · 16:9 1080p 5s | `bytedance/seedance-2.0` 13.97 · $0.37/s · 16:9 1080p 5s | `bytedance/seedance-2.5` 13.96 · $0.57/s · 16:9 1080p 5s |
| a shot that continues the one before | draft | `minimax/hailuo-3-max` 8.43 · $0.080/s · 16:9 768p 5s | `bytedance/seedance-2.0-mini` 7.93 · $0.076/s · 16:9 720p 5s | `google/veo-3.1-lite` 7.9 · $0.030/s · 16:9 720p 6s |
| a shot that continues the one before | standard | `google/gemini-omni-1.2-flash` 11.7 · $0.070/s · 16:9 720p 5s | `bytedance/seedance-2.5-flash` 11.52 · $0.15/s · 16:9 720p 5s | `bytedance/seedance-2.0` 11.52 · $0.15/s · 16:9 720p 5s |
| a shot that continues the one before | premium | `google/veo-3.1` 13.03 · $0.20/s · 16:9 1080p 6s | `black-forest-labs/flux-3-video` 12.37 · $0.29/s · 16:9 1080p 5s | `google/gemini-omni-1.2-flash` 12.12 · $0.10/s · 16:9 1080p 5s |
| a 12-second unbroken move | draft | `minimax/hailuo-3-max` 11.27 · $0.080/s · 16:9 768p 12s | `x-ai/grok-imagine-video-1.5-lite` 10.9 · $0.030/s · 16:9 720p 12s | `heygen/heygen-video-1` 10.75 · $0.035/s · 16:9 768p 12s |
| a 12-second unbroken move | standard | `google/gemini-omni-1.2-flash` 15.03 · $0.070/s · 16:9 720p 12s | `bytedance/seedance-2.5-flash` 14.85 · $0.15/s · 16:9 720p 12s | `bytedance/seedance-2.0` 14.85 · $0.15/s · 16:9 720p 12s |
| a 12-second unbroken move | premium | `bytedance/seedance-2.5` 16.06 · $0.57/s · 16:9 1080p 12s | `black-forest-labs/flux-3-video` 15.71 · $0.29/s · 16:9 1080p 12s | `google/gemini-omni-1.2-flash` 15.45 · $0.10/s · 16:9 1080p 12s |

## Pictures

The top three for each kind of picture at each tier: score, a rough dollars an image, and the size asked for (none shown: the model's own default, about 1K).

| Picture | Tier | First | Second | Third |
| --- | --- | --- | --- | --- |
| a photo | draft | `bytedance-seed/seedream-5-0-flash` 5.6 · $0.020 | `qwen/qwen-image-2.1-turbo` 4.2 · $0.015 | `google/gemini-3.1-flash-lite-image` 3.9 · $0.020 |
| a photo | standard | `bytedance-seed/seedream-5-5` 7.6 · $0.040 | `black-forest-labs/flux-3-image` 6.8 · $0.050 | `bytedance-seed/seedream-5-0-flash` 6.4 · $0.020 |
| a photo | premium | `bytedance-seed/seedream-5-5` 8.16 · $0.052 · 2K | `google/gemini-3-pro-image` 7.56 · $0.25 · 4K | `black-forest-labs/flux-3-image` 7.5 · $0.090 · 4K |
| a portrait of someone kept in the cast | draft | `bytedance-seed/seedream-5-0-flash` 13.4 · $0.020 | `google/gemini-3.1-flash-lite-image` 12.9 · $0.020 | `qwen/qwen-image-2.1-turbo` 11.4 · $0.015 |
| a portrait of someone kept in the cast | standard | `bytedance-seed/seedream-5-5` 17.8 · $0.040 | `google/gemini-nano-banana-2.1` 17.4 · $0.040 | `google/gemini-nano-banana-3` 16.65 · $0.040 |
| a portrait of someone kept in the cast | premium | `google/gemini-3-pro-image` 19.56 · $0.25 · 4K | `bytedance-seed/seedream-5-5` 18.36 · $0.052 · 2K | `google/gemini-nano-banana-2.1` 17.96 · $0.072 · 4K |
| a product shot | draft | `google/gemini-3.1-flash-lite-image` 13.2 · $0.020 | `bytedance-seed/seedream-5-0-flash` 12.6 · $0.020 | `qwen/qwen-image-2.1-turbo` 11.7 · $0.015 |
| a product shot | standard | `google/gemini-nano-banana-2.1` 19 · $0.040 | `google/gemini-nano-banana-3` 18.25 · $0.040 | `bytedance-seed/seedream-5-5` 17.1 · $0.040 |
| a product shot | premium | `google/gemini-3-pro-image` 20.06 · $0.25 · 4K | `google/gemini-nano-banana-2.1` 19.56 · $0.072 · 4K | `google/gemini-nano-banana-3` 18.81 · $0.072 · 4K |
| a poster with words | draft | `qwen/qwen-image-2.1-turbo` 9 · $0.015 | `bytedance-seed/seedream-5-0-flash` 8.5 · $0.020 | `google/gemini-3.1-flash-lite-image` 7.2 · $0.020 |
| a poster with words | standard | `qwen/qwen-image-3-pro` 11.7 · $0.050 | `tencent/hy-image-v3.5-preview` 11.4 · $0.040 | `bytedance-seed/seedream-5-5` 10.7 · $0.040 |
| a poster with words | premium | `qwen/qwen-image-3-pro` 12.4 · $0.065 · 2K | `openai/gpt-image-2` 12.22 · $0.080 | `google/gemini-3-pro-image` 12.16 · $0.25 · 4K |
| an illustration | draft | `bytedance-seed/seedream-5-0-flash` 4 · $0.020 | `qwen/qwen-image-2.1-turbo` 3 · $0.015 | `google/gemini-3.1-flash-lite-image` 2.7 · $0.020 |
| an illustration | standard | `tencent/hy-image-v3.5-preview` 5.4 · $0.040 | `bytedance-seed/seedream-5-0-flash` 4.8 · $0.020 | `bytedance-seed/seedream-5-5` 4.7 · $0.040 |
| an illustration | premium | `tencent/hy-image-v3.5-preview` 5.96 · $0.072 · 4K | `bytedance-seed/seedream-5-5` 5.26 · $0.052 · 2K | `black-forest-labs/flux-3-image` 5.1 · $0.090 · 4K |
| a logo | draft | `recraft/recraft-v4.1-vector` 8.3 · $0.040 |  |  |
| a logo | standard | `recraft/recraft-v4.1-vector` 9.9 · $0.040 | `recraft/recraft-v4.1-pro-vector` 9.1 · $0.080 |  |
| a logo | premium | `recraft/recraft-v4.1-vector` 10.46 · $0.040 | `recraft/recraft-v4.1-pro-vector` 10.22 · $0.080 |  |
| an edit of a photo | draft | `google/gemini-3.1-flash-lite-image` 10 · $0.020 | `bytedance-seed/seedream-5-0-flash` 7.9 · $0.020 | `qwen/qwen-image-2.1-turbo` 7.8 · $0.015 |
| an edit of a photo | standard | `google/gemini-nano-banana-2.1` 13.3 · $0.040 | `google/gemini-nano-banana-3` 12.55 · $0.040 | `bytedance-seed/seedream-5-5` 11.1 · $0.040 |
| an edit of a photo | premium | `google/gemini-nano-banana-2.1` 13.86 · $0.072 · 4K | `google/gemini-3-pro-image` 13.56 · $0.25 · 4K | `google/gemini-nano-banana-3` 13.11 · $0.072 · 4K |
