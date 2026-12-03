# UI SDK explainer: review of the v3 render

Reviewed: `video.mp4` (2,434 frames, 81.1 s) and its `plan.json`, against the revised plan and `gen.py`. Frames
are in `build/uisdk/review-v3/`: the middle of every hold plus four frames inside every transition (`f/`, listed in
`frames.json`), labelled contact sheets `sheet-0.png` … `sheet-13.png`, full-size checks in `x/`, and a
frame-to-frame difference of every frame (`diffs.json`) used to find pops. I could not listen to the audio. Sync is
judged from the plan: each narrated beat's incoming transition starts on its line, and the voice clips show where
the take was split.

Severity: **blocker** = visibly broken; **major** = clearly visible flaw or a weak beat; **minor** = polish. Times
are video seconds (frame / 30).

## Issues

1. **Blocker. Text and parts inside an opaque panel that stays on screen vanish on the first frame of the
   transition (four places).** During a morph s2v draws the incoming slide's copy of a matched element above
   everything on the outgoing slide, and that copy starts with the outgoing slide's fill colour. So when a panel
   with a solid background stays on screen, it covers anything inside it that is meant to fade out or crossfade,
   from frame 0. Measured:
   - **2.43 s, s1-b (frame 73):** the `<Select />` label disappears on the transition's first frame, leaving an
     empty grey chip (`x/chip.png`). This is the hook's key image.
   - **17.10 s, s3-a (frame 513), the biggest jump in the film (mean |Δ| 2.61):** callouts 1–3, the three names
     and one-liners, the leaders, the second selection bar and the "pro" box all vanish in one frame under the
     `sp` panel (`x/pop513.png`).
   - **50.60 s, s6-a (frame 1518, |Δ| 3.16):** the code, `user-picker.ts`, the prompt and the framework block all
     vanish under `cdp`/`pk`. Then, as `pk` slides right, a strip of the framework block reappears clipped
     ("REAC…", "Wel…") for about 10 frames (50.7–51.1 s, `x/1525.png`). This is the "REACT / Web" artefact you
     already knew about. Severity: part of this blocker, because the pop comes first.
   - **56.47–57.23 s, s6-c (frames 1694–1716):** the trigger is blank for **23 frames (0.77 s)**. "Assign to"
     disappears under `pt` on the first frame of the morph, and "Grace Hopper" only fades in after the 0.5 s delay.
     This is the payoff of the "allow" beat, right on the click sound (57.07 s): major on its own.
   - Same cause, smaller: the travelling callout's digit (`cmt`) is blank for a few frames at each step in s5-f,
     s5-g and s5-h (`cm` covers the old digit); `dchk` inside `d-sel` at 24.3 s.

   *Fix in gen.py:* give every box that stays on screen across a morph with something fading out or changing
   inside it a **transparent fill on both keyframes** (the starting colour comes from the outgoing keyframe, so
   both sides must be transparent). Concretely: in `B()`, map `bg == BG` to `'transparent'`. `#0a0a0a` on
   `#0a0a0a` looks identical; the only difference is the hairline grid showing through, which matches the site.
   That covers `sp`, `pk`, `sa..sd` and the bento cells. Also set `cdp` (`CODEP`, `bridge`), `pt` and `pt0` to
   `'transparent'`: the brief says the site's code blocks sit on #0a0a0a, and its inputs are 1 px #ffffff26
   outlines. For the s1-b chip, either use an outline chip (`B('sp', …, 'transparent', INP)`), or, better, keep
   `chip-t` and let it travel: on s1-b put the same `<Select />` text in place of the panel's `SELECT` label.
   Same words, so it travels and scales, and nothing has to fade out. For `cm`, add a transparent fill and a
   blue border, or put the digit beside the square.

2. **Major (reported by the user). 24.3–33.9 s, s4-a / s4-b / s4-c. The behavior grid looks half-loaded.**
   Confirmed on `x/796.png` (s4-a hold):
   - Cell 01 is an empty box.
   - The whole bottom row (05–08) is four empty boxes.
   - Inside each card the number sits at +20 px, then about 100 px of nothing, then the name at +150 and the
     description at +200. The text floats mid-card, unattached to its number.
   - The bento ends at y 816, leaving an empty 264 px band below it in s4-a and s4-b. The strip only fills it in
     s4-c.
   - s4-b fills the grid in the first 0.8 s and then **does not change for 3.6 s** (max frame change 0.00) while
     "Add the U I S D K skill to your agent, and it learns them all" plays. The adding of the skill is never shown.
   - s4-c is fine apart from the same gaps inside the cards.

   It reads as a broken layout, not as "pieces arriving". *Fix in gen.py:*
   - **Land the pieces in 01–03, in reading order.** The order is marked illustrative, so set
     `CID = {1: 'd-ta', 2: 'd-pop', 3: 'd-sel'}` and reorder `CARDS` to typeahead, popup, selection, roving focus,
     reorder, resize, viewport, virtualizer.
   - **Show the grid complete from s4-a.** In `bento()`, add every card's content on every S4 keyframe. Cards not
     yet "learned" get `o=.3`. The three landed cards are at 1 with blue numbers. In s4-b their opacity rises to 1
     in reading order (the current `delays`), and nothing is created from empty boxes.
   - **Group each card's content.** Number at +24, name at +68, description at +112, cards 220 tall (rows at y 216
     and 436, bento ends at 656). If the 300 px height stays, fill the top with a tiny line icon per behavior, as
     on the site (popup box, ↑↓ arrows, check, box with arrow). Don't leave it empty.
   - **Use the band below for the skill.** Split s4-b in two:
     - s4-b1, "Paste one prompt, and your agent gets the U I S D K skill.": the strip `cs` (y 700–860) types
       `npx skills@latest add vercel-labs/ui --skill ui-sdk`. This is from the brief; reuse `typing()`, mono 32.
     - s4-b2, "It learns them all, and how they fit together.": the five dimmed cards light up. Brief: "It learns
       all the behaviors and how they fit together."
     - s4-c turns the same strip into the counter, so the band is used throughout.

3. **Major. 6.67–7.03 s, s2-a (frames 200–210). The selected "Production" row disappears for 11 frames.** On the
   first frame of the explode the blue selection bar `psel` covers the row-3 text (`x/205.png`; the text's pixel
   count goes from 857 to 0 at frame 200 and recovers at 211). Cause: `exploded()` adds the rows **before**
   `psel`, so `psel` paints over them. *Fix:* in `exploded()`, emit every box before every text: move
   `*rows(...)` after `B('psel', …)` and `P('pchk0', …)`, as `select()` already does. Better, make "boxes first,
   texts last" a rule in `R()`'s caller: sort `els` so `t == 'B'` items come first.

4. **Major. Length: 81.1 s against about 90 s, because the voice is fast.** The twelve voice clips add up to 70.0 s
   for 206 words, **≈ 177 wpm** (the plan assumed 150). Add about 9 s of *content*, not padding. In priority order:
   - **s4-b split** (issue 2): +9 words, one more beat. **+3.5 s.**
   - **s6-a2 (new), "It sees every component, and the actions it can take."** (from the brief: the snapshot lists
     components, their state and actions). Reveal the snapshot line by line on the words: `sn1` on s6-a,
     `user-picker` on "every component", `actions setValue` on "actions". +10 words, one beat. **+3.5 s.**
   - **Speak the s5-a question again, "So how do you build a component?"** (it is silent now, 1.0 s). +7 words.
     **+1.4 s net.**
   - **s1-b `data-duration` 1.0** (issue 7): a pause after "and it can build a Select." that suits "And only a
     Select." **+0.5 s.**
   - That gives ≈ 90 s. Don't stretch the silent holds (s6-e already sits silent for 2.3 s after "at less than half
     the cost"; the end has 2.1 s after the voice). If anything, shorten s6-e's minimum from 2.8 to 2.0.

5. **Major. 13.4–17.1 s, s2-d. The "jump to an item" is shown on a piece dimmed to 40 %.** "Production" turns blue
   (correctly after "pro" is typed), but it sits in the popup column at opacity 0.4, so the match is a faint blue
   on near-black (`sheet-2`, frames 436–480). The line's whole point is that jump. *Fix:* in `exploded(3)`, keep
   `r3` (and `pp0`) at opacity 1: give `rows()` a per-row opacity, or append `dict(r3, o=1)`. Optionally also
   turn the row's background into a `psel`-style bar.

6. **Minor. 45.9–50.6 s, s5-i. The framework tabs run ahead of the voice.** The `fw` sub-deck shows React at
   47.07 s and Web Components at 49.42 s. With the line spoken over 45.9–50.6 s (≈ 0.36 s per word), "React"
   comes at ≈ 48.2 s and "Web Components" at ≈ 49.7–50.4 s, so the picture leads by about 1 s and steps more
   slowly than the names. *Fix:* `H('fw', …, 1.2)` → `2.1`, and `fw.html` holds `[.5, .35, .35, .35, .1]` →
   `[.2, .2, .2, .2, .1]` (0.4 s per name with the 0.2 s morph). Check on the next render.

7. **Minor. 2.43–3.9 s, s1-b. The finished big Select is on screen for only about 0.6 s.** Its content enters at
   55 % of the morph plus a 0.2 s delay, and s1-b holds 0.47 s before it shrinks into slot A. *Fix:*
   `data-duration` 1.0 on s1-b (it also lengthens the video, issue 4), or drop `dl=.2` in `select(BIG, dl=.2)`.

8. **Minor. 8.87–11.4 s, s2-b. "It opens next to its button" has no picture of opening.** The popup is static; only
   the callout and label arrive. *Fix:* in s2-a park `pp0` at height 0 under `pt0` (rows at `o=0`); in s2-b grow
   it to (160, 340, 640×300) and let the rows enter. The opening is then the hero move of the beat. This is the
   one place where the first S2 frame's rows would wait, so keep `r1..r3` travelling and dim them to 0 rather than
   exiting.

9. **Minor. 52.7–56.5 s, s6-b. 3.1 s without change while the line is spoken.** The request reaches the gate in
   the first 0.7 s, then the frame is still. *Fix:* split into "It reads the page" (the snapshot lines brighten
   from muted to ink, one at a time) and "and works the controls, without screenshots." (`setValue` and `k1`). Or
   let `sv` enter with `data-delay` ≈ 1.2 s (nothing travels in this beat).

10. **Minor. 19.3–24.3 s, S3. The built components are small.** The autocomplete and combobox are 30 px text in
    588×384 cells (about 30 % of the frame's width), and the agent's piece chips are 28 px. They read at full size
    but are thin as heroes for 1.1 s beats. *Fix (optional):* slot text 34–36 px and inputs 72 tall. Or dim the
    agent panel to 0.5 during s3-b…d, so the slot being built is the only bright thing.

11. **Minor. 0–6.7 s and 17–24 s, the agent panel.** A 432×792 #171717 slab with only "AGENT" and ">" reads as an
    empty sidebar for most of S1. *Fix:* make it transparent with a hairline border (also needed by issue 1's
    rule, if it ever stays on screen with exits inside), and in S1 show the `<Select />` chip as the only thing
    in it, at its vertical centre (it already is). Low priority.

## Did the 25 plan issues get fixed in the picture?

| # | In the render |
| --- | --- |
| 1 sub-deck replay | **Fixed.** "gra", "sta" and the prompt stay typed on later beats; carets blink (checked frame by frame on "pro") |
| 2 boxes empty, content as siblings | **Fixed as built, but it exposed issue 1:** opaque panels that stay cover anything fading out inside them |
| 3 S6 cause and order | **Fixed.** The request waits at the outline gate, the gate turns blue, then the picker selects; the line names the cause |
| 4 zoom target | **Fixed.** The cut zoom pushes into the line at the centre (frame 1774) |
| 5 script length | **Over-corrected.** 206 words at ≈ 177 wpm gives 81 s (issue 4) |
| 6 text travels | **Fixed.** Rows travel and grow 30 → 44 px; picker texts travel in s6-a. One drop-out (issue 3) |
| 7 readability | **Fixed** (28 px floor, code 44 px, framework name 56 px). S3 is still small (issue 10) |
| 8 s4-b picture vs words | **Partly.** The line now matches the cards filling, but the cards fill in 0.8 s and the skill is never shown (issue 2) |
| 9 schematic bars | **Fixed.** "½" ticks, the blue bar stops short, labels in the homepage's words |
| 10 agent body | **Partly.** The panel exists, but it is mostly empty (issue 11) |
| 11 end card | **Fixed.** Two-part reveal; "behaviors", then "build"/"drive" in blue |
| 12 ambient restart | **Fixed.** Only steps() blinks remain |
| 13 draw-on | **Fixed.** Leaders, checks, the line and the bars draw visibly |
| 14 blue sparingly | **Fixed.** One blue item at a time; earlier callouts become outlines |
| 15 abstract "?" | **Fixed** |
| 16 list pauses | **Fixed.** S3's list is one voice clip; S5's list has 0.2–0.3 s splits |
| 17 match after typing | **Fixed in timing**; hard to see (issue 5) |
| 18 snapshot wording | **Fixed** |
| 19 TTS respellings | In the deck; cannot be verified by ear here |
| 20 screen = voice | **Fixed** |
| 21 `source: "agent"` | **Fixed** (gone) |
| 22 end hold | **Fixed.** 2.1 s still after the voice, music fades |
| 23 move-up | **Fixed** |
| 24 card names | **Fixed** (fit) |
| 25 transitions on the outgoing section | **Fixed** |

## Good, keep

- The story lands. Hook ("And only a Select") → pieces → any component → behaviors and 50+ → ask, it builds →
  it uses it, under the app's control → faster and cheaper → the site's tagline, almost all in the site's words.
- The explode with travelling, growing rows; the second selection bar for "one or many"; "pro" typing into the
  match; the callout that travels from token to token; the picker growing out of the code panel; the request
  waiting at the gate before the picker reacts; the cut zoom through the direct line into the bars.
- Theme fidelity: #0a0a0a, the hairline grid, Geist and Geist Mono, square corners, uppercase mono labels, one blue
  thing at a time, flat white/blue buttons. It looks like ui-sdk.dev.
- Picture–word sync is right on almost every beat (the voice starts each transition), and continuity is good: no
  object vanishes and reappears, apart from the pops in issues 1 and 3.
