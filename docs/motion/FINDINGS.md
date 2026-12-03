# Motion-design prompt and skill: findings (2026-11-22)

**Status: saved, not wired in.** `system-prompt.md` (role: "you are a motion designer") and `skill/SKILL.md` (how to do it
with s2v) are used by nothing yet: not the Studio agent's PREAMBLE, not the MCP connector's note or `get_guide`. Tested
only on subagents. No code changed for this; decided with the user to change nothing until later.

## Why

Models (Gemini Flash in Studio, Claude Opus over the connector) produced technically correct but generic videos: weak
design, no clear focal points, motion not planned. The idea: tell the model it is a motion designer, what motion
graphics is for and how a motion designer works, plus a skill that maps the craft onto s2v's features.

## Sources (existing skills, checked 2026-11-22)

| Skill | Licence | Fit |
| --- | --- | --- |
| [LottieFiles motion-design-skill](https://github.com/LottieFiles/motion-design-skill) | MIT | General principles (emotion → easing, hero staging, 3 motion layers, stagger budgets, 1/3 rules); UI scale (ms durations), no camera or scene continuity |
| [HeyGen Hyperframes `/hyperframes` skill](https://github.com/heygen-com/hyperframes) (`references/motion.md`, `spec.md`, `storyboard.md`) | Apache-2.0 | Film scale, closest to s2v: shot spec (GOAL/LOOK/MOTION/SHOTS/BANNED), hero ≥ 40% of frame, ease by role, exits 40–50% shorter, overlaps, holds, cause-based transitions, a "generated look" banned list. About 40% is its own GSAP/CLI contract |
| [design-motion-principles](https://github.com/kylezantos/design-motion-principles), [iart-ai motion-skills](https://awesome.ecosyste.ms/projects/github.com%2Fiart-ai%2Fmotion-skills), [Remotion skills](https://www.remotion.dev/skills) | various | UI motion, Remotion/React specific; not used |

None works with s2v as-is. Ours paraphrase and condense the first two (credited at the end of `system-prompt.md`) and
map every principle onto s2v features (morph with the same `data-id`, camera wrapper, grow-from-a-point, draw-on, dim
the context, sub-decks, `data-media`, `data-stagger`/`data-delay`/`data-ease`, zoom/move transitions).

## The test

Same user request both times ("engaging narrated Dijkstra explainer, 90–120 s"), same model (Claude Opus 5.5, high
effort, as a subagent), through the s2v connector's MCP endpoint (via a small MCP client, because this session's
`mcp__s2v__*` tools failed to connect at startup). Only difference: the second run read `system-prompt.md` and
`skill/SKILL.md` first and wrote a shot spec (`samples/dijkstra-motion-SPEC.md`) before the generator.

| | Run 1: guide only | Run 2: motion-designer prompt + skill |
| --- | --- | --- |
| Project / version | `nzc2fr5by3ag` v3 | `3khykzuy7uuf` v4 |
| Video | 90.8 s, 2,724 frames | 103.6 s, 3,108 frames |
| Generator | 79 lines, 8.9 KB → 24 keyframes (21.9×) | 104 lines, 10 KB → 33 keyframes (18.9×) |
| Audio | 4 takes, 1:28 speech, 5 sounds, −14.0 LUFS | 6 takes, 1:40 speech, 6 sounds, −14.0 LUFS |
| Renders | 3 (v1 + 2 patches) | 4 (v1 + 3 patches) |
| Agent cost | 222K tokens, 15.5 min | 288K tokens, 25 min |
| Contact sheet | `samples/dijkstra-baseline-sheet.png` | `samples/dijkstra-motion-sheet.png` |
| Generator | `samples/dijkstra-baseline-gen.py` | `samples/dijkstra-motion-gen.py` |

**Run 1** is the generated look the new prompt bans: dark navy void, a small graph at the left, a side "closest first"
panel, a corner title, the same frame for 90 s, no camera, focus only by small recolours.

**Run 2** is clearly better:
- a concept and a look: warm paper and ink, one vermilion accent, Space Grotesk;
- a cause-based opening: "Shortest path." zooms through the full stop, which becomes node A, then the camera pulls back to reveal the map;
- the graph fills the frame; the camera drifts with the visited node, pulls back for the payoff, shrinks the map aside for the ending;
- clear roles: active node vermilion, visited ink, unvisited grey; roads draw on as they are checked;
- a story twist: "The obvious route: 13" loses to "12, not 13".

Still weak in run 2 (not reviewed by ear yet, by either of us):
- captions small and in the top-left corner (the prompt bans corner labels);
- the "why" scene (a caption change and a recolour) and the "Map apps" ending are thin; the last frames are mostly empty;
- only 2 transition kinds (zoom-in cut, morph): it chose one persistent map, which the prompt's "3–5 kinds" conflicts with.

## Run 3: Sonnet 5.5 with the same prompt and skill

Same brief, same saved prompt and skill (read from this folder; told not to read the other runs), Sonnet 5.5 at high
effort; its brief also mentioned the audio split bug's workaround.

| | Run 2: Opus 5.5 high | Run 3: Sonnet 5.5 high |
| --- | --- | --- |
| Project / version | `3khykzuy7uuf` v4 | `24jty3cps7e5` v4 |
| Video | 103.6 s, 3,108 frames | 97.0 s, 2,910 frames (v1 was 81 s: too little narration, it added three beats) |
| Generator | 104 lines, 10 KB → 33 keyframes (18.9×) | 162 lines, 12 KB → 31 keyframes (22.6×) |
| Audio | 6 takes, 1:40 speech, 6 sounds | 10 takes, 1:32 speech, 9 sounds (23 sfx clips), −14.0 LUFS |
| Renders | 4; whole gen.py once to render (+3 lints), 3 patches | 4; whole gen.py twice (v1, v3 rewrite), 1 patch (2 edits) |
| Agent cost | 288K tokens, 25 min | 299K tokens, 23 min |
| Contact sheet / generator | `samples/dijkstra-motion-*` | `samples/dijkstra-sonnet-*` |

What Sonnet did well: a close-up on A that pulls back to the map; per-node camera framing (1.2–1.5×) with a dramatic
push onto D; the arithmetic shown on the roads as it happens ("0+14=14", "9+2=11", "20+6=26"); a story setup ("another
route costs 14 + 10 = 24"); a big "21 total cost" payoff; one persistent rule strip; 0 lint warnings; one `data-media`
ring pulse for ambient life. Transitions: morphs almost everywhere (varied eases, delays, staggers), one `zoom-in cut`
into the run and one `zoom-out cut` for the closing pull-back; no plain fades or hard cuts.

Weaker than run 2: the graph sits in the left two thirds for most of the film and small at the start and end; text is
small (edge weights and the strip at ~36–44 px, the rule strip a thin line at the bottom); a sum label crossfades over
its road weight ("7+10=17" over "10"); a 7 s near-still final hold; it rewrote the whole generator once instead of
editing.

**Both models chose almost the same look:** warm paper, ink, one orange/vermilion accent, round nodes. The prompt bans
the dark void, and the skill's LOOK line and examples nudge toward a light, minimal, editorial look. Risk: every video
looks alike. Next edit: ask for a concept-driven look per film (from the topic and audience) and give contrasting
example looks, or ban the paper-and-orange default once it becomes the default.

## Feedback on the prompt and skill (from runs 2 and 3, with the user's view)

To fold in when the prompt and skill are next edited:
1. **Stagger and camera don't mix:** `data-delay`/`data-stagger` delay all of an element's tracks, its move included, so in a beat where the camera moves the delayed elements lag the camera and fly across the frame. Rule: never stagger in a camera beat; split into a camera beat and a stagger beat; keep delays per keyframe, not in carried-over state.
2. **Continuity beats transition variety:** in a one-world film, "objects persist" wins over "use 3–5 transition kinds".
3. **Ambient elements need one id per instance:** a single matched pulse ring travelled between nodes as a ghost circle.
4. **Hold rule:** "0.5 s + 0.3 s per word" applies to silent beats only; narrated beats are timed by the voice.
5. **Label placement:** add a rule or helper to keep labels and tags off roads/edges (they overlapped in v1).
6. **Hero ≥ 40% of the frame** doesn't fit a whole-graph diagram; the camera following a node at ~1.45× cut neighbouring nodes in half at the frame edge. **The user does not see that as a problem: in v2 it read as a nice effect.** So no camera-clamp rule; at most mention that partial crops at the edge are fine when the focus is clear.
7. Worked well, keep: the shot spec, the camera wrapper WITHOUT a `data-id` (elements inside morph to their camera-space places), grow-from-a-point and draw-on recipes, role/camera state per beat, the review checklist.
8. **Text that changes size or place crossfades as an overlay** (run 3): "7+10=17" over "10", rule text over strip text for half a second. Recommend separate elements faded by opacity (a strip element, a rule element, a sum label) instead of one element whose text changes.
9. **Label halos:** `-webkit-text-stroke` with `paint-order` painted over the glyphs and the labels vanished (run 3); stacked `text-shadow` halos worked. Add a "knock-out behind labels" recipe.
10. **Camera option (b):** run 3 baked the camera into each element's position and size in the generator (no CSS transform) and found that safe; run 2 used a transformed wrapper without a `data-id` and it also worked. Say both work; baking is the simplest.
11. **Ambient life:** camera creep during holds isn't a feature (only a morph between keyframes); the skill's "camera creeping 1–2% over the hold" needs a silent keyframe or a slow morph, or should go. A plain non-cut `zoom-out` between different compositions ghosts both, so it used cut zooms; say so.
12. **Length:** narration sets the length; 81 s came out for a 90–120 s brief. Tell the model ~150 words per minute, i.e. budget the script's word count from the target length.
13. Text size: the 28 px minimum still reads small on dense graphs; ask for 40 px+ for anything the narration refers to.
14. Untested precaution: run 2 tilted every road slightly because a perfectly horizontal/vertical line has a zero-height box; whether straight lines really pop under camera scale is unchecked.

## Run 4: LLM explainer, Opus 5.5 high, local voice (2026-11-23)

Same prompt and skill plus a short list of corrections from runs 2–3 (cut-zoom ease, no stagger in camera beats,
separate elements for changing text, one id per ambient element, ~150 words a minute); narration from the local Kokoro
container (`AUDIO_VOICE_PROVIDER=local`, voice `af_heart`), effects and music from ElevenLabs.

- `hgssq0numhsl` v3: 94.7 s, 2,841 frames, −14.0 LUFS. gen.py 180 lines, 14 KB → 42 keyframes (9.6×). 3 renders (whole
  gen.py once, 2 patches), 283K tokens, 24 min. Samples: `samples/llm-opus-local-voice-*`.
- Concept "the guessing typewriter": one sentence ("The cat sat on the ___") carries the film: typed, guessed, a wall of
  pages (training data), corrected ("west" → "east" with a check), tokenised (with token ids, "unbelievable" splitting),
  mapped into a meaning space, attention arcs ("it" → "mat"), next-token probabilities as bars, the sentence extended,
  "predicts, not looks up facts", ending on a new blank. Transitions: morphs (all camera moves), a whip, a cut zoom in
  and out (`expo.inOut`), a closing fade; varied entrances. The strongest story of the four runs.
- Weak: the look is again warm paper + vermilion (now IBM Plex Mono), although the brief asked for a look fitting the
  topic; a lot of empty frame and small type in several shots (the meaning map, token ids, the panel); ambient life is
  only a caret blink. 63 `overflow` warnings from the intentionally off-canvas wall of pages.
- Short lines shorter than their morph got 1-frame holds; the model added `data-duration` minimums. Add to the skill:
  a run of short lines needs minimum holds.
- **s2v bug found (not fixed):** several `data-take` markers fail with "invalid plan: voice clip N overlaps voice clip
  N+1". `voiceTiming()` (`html-video/src/plan/audio.ts`) starts a new take's clip at its file's beginning, `L.start`
  seconds before its first line, while the previous take plays 0.25 s past its last line and the gap is 0.35 s: any take
  whose file has more than 0.1 s of silence before its first line overlaps. Kokoro files start with ~0.25–0.3 s of
  silence (ElevenLabs ~0–0.05 s, so it never showed). Fix: start a new take's clip just before its first line (offset
  `max(0, L.start − ~0.05)`), trimming the leading silence. Workaround used: one take for the whole script.

## Run 5: UI SDK (ui-sdk.dev), planned pipeline with a reviewer (2026-11-24)

Pipeline: research (browser: site text, docs, measured theme tokens, real code → `BRIEF.md`) → Opus planner
(UNDERSTANDING → SCENES → SCRIPT → KEYFRAMES) → Opus reviewer on the plan (25 issues: 3 blockers, 11 major, 11 minor)
→ planner revises (`DECISIONS.md`) and builds → reviewer on the render (11 issues: 1 blocker, 4 major, 6 minor, plus the
user's own note on the behavior grid) → final fixes. Local Kokoro voice, one take. All files: `samples/uisdk/`.

- `mwms8qrtpu18` v4: 86.3 s (target ~90; the voice reads ~177 wpm, not 150), 2,590 frames, −14.1 LUFS; gen.py 301 lines
  → 33 keyframes (4.2×, flags literal markup). Agent cost: planner/builder ~454K tokens, reviewer ~350K; ~1.5 h of agent
  time including a session restart (v2 died mid-render and stays "rendering" on the platform).
- **The reviewer paid off:** the plan review caught three bugs before anything was rendered (typing sub-decks replaying on
  every keyframe that keeps the host; content nested in growing boxes stretching or vanishing; the speed claim credited
  to the permission gate), and the render review found the remaining visible ones.
- **Strongest theme fidelity of all runs:** it looks like ui-sdk.dev (dark, Geist / Geist Mono, hairline panels, square
  corners, one blue, mono labels, the real code and the site's headline and buttons at the end) — the measured tokens in
  the brief did that; the earlier "paper + accent" convergence did not happen when the look was given.
- **s2v limitation that every model hits:** an opaque panel that stays across a morph covers, from the first frame, any
  content of the outgoing slide that is meant to fade or change inside it (the incoming clip paints over the outgoing
  one). It caused the clipped "REACT / Web", the blank picker trigger (0.77 s) and the biggest jump in the film. Workaround:
  transparent (outline) panels on both keyframes. Belongs in the skill now; worth fixing in s2v (e.g. draw the incoming
  copy of a matched, unchanged panel below the outgoing content during the morph).
  **Better workaround (v8, keeps solid panels):** the generator copies every element of the outgoing keyframe that is
  leaving into the incoming keyframe at opacity 0, at the same stacking position it had (after the last element both
  keyframes share). A text that changes gets a new id, and its old text becomes such a copy, fading as the new one
  arrives. Everything is then drawn in the incoming clip, so it fades out above the solid panel instead of disappearing
  under it. Sub-deck hosts are copied only when static (a replayed typing sub-deck would restart). Also found: one id
  used by two different elements on neighbouring keyframes (a code span `k1` and a path `k1`) makes them morph into
  each other.
- **Still weak:** small type in many shots (labels and panel text ~20–30 px at 1920×1080; several shots are mostly an
  empty outline panel), so it reads more like a UI demo than a bold explainer; a check mark disappearing under the
  selection bar when it flies into the grid; the framework label fading in place under the sliding picker panel.
- Voice: the narration spells "U I S D K"; pronunciation not yet checked by ear. Words-per-minute for Kokoro: budget
  ~175 wpm, not 150.

## Glitchy zoom at ~27 s in run 3 (found by the user)

Sonnet's `zoom-in 0.8 amount=1.5 cut ease=power3.in` from the rule shot into the run (frames 817–841, `24jty3cps7e5` v4):
- **The in-ease puts the cut at frame 21 of 24**, because a cut zoom cuts where the eased progress reaches 0.5. So the outgoing slide creeps and then lurches (the scale jumps between frames 833 and 834), and the incoming half of the move (scale 0.72 → 1) happens in 3 frames: a snap.
- **Both slides show the same graph at a similar size.** The outgoing graph is pushed to 1.48× just before the cut, and the incoming graph starts at 0.72× just after it. The graph visibly shrinks by half for one frame and then snaps back: it reads as a glitch, not a push.
- **Our skill recommended this:** its "zoom through" recipe says `zoom-in 0.6 amount=2–3 cut ease=power3.in`. That is wrong for s2v's cut zoom. Fix the recipe to a symmetric ease (`power2.inOut` or `expo.inOut`, which put the cut in the middle; the promo test used `expo.inOut`) and to "only into a NEW world or detail; when both shots show the same object, morph the camera instead".
- Possible tool-side guard (not built): lint warns when a cut zoom's incoming or outgoing half is under ~5 frames, or when the two slides share matched `data-id`s (the same object on both sides of a cut zoom changes size abruptly).

## Bugs and connector issues found (not fixed)

- **Audio cache reuses an old line split (blocks rendering; hit in runs 2 and 3).** The TTS cache key is the take's joined text; the cached JSON stores per-line times. Splitting one narrated sentence differently across keyframes (same joined text) reuses the cached split, and `lint_deck` / `patch_render` fail with `Cannot read properties of undefined (reading 'start')`. Fix: cache the full per-character alignment and compute line times per request (`src/lib/audio.ts`, `take()`). Workaround: reword the line.
- **`render`'s contact sheet (MCP) is 16 evenly spaced frames** from the s2v service, not one tile per keyframe like Studio's and like the guide's "keyframes" mode; a mid-morph tile misled run 1. The labels also cover the frame's top-left.
- **`lint_deck` spends ElevenLabs credits** (it runs the audio step) but its description says it stores nothing; say so (the cache makes the following render free).
- **`bad-id` warning count is per occurrence** ("×1312" for 74 ids); counting distinct ids would read better.
- Test setup only, not a product bug: `get_frames` / `get_contact_sheet` failed because the platform hands s2v `minio:9000` URLs (docker network) while the test ran a new s2v service on the host. With the rebuilt Docker `s2v` image this works.

## Next (not started)

1. Fold the feedback above into `system-prompt.md` and `skill/SKILL.md`.
2. Wire them in: the role into the Studio PREAMBLE and the MCP platform note; the skill as a section of `get_guide` or its own tool (`get_motion_skill`), read before writing a deck.
3. Fix the audio-cache bug; return the keyframe contact sheet from MCP `render`.
4. Re-test with Gemini Flash in Studio (the model with the weakest design judgement), then review both videos by ear.
