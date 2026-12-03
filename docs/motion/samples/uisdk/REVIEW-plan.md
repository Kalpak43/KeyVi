# UI SDK explainer: review of the plan

Reviewed: UNDERSTANDING.md, SCENES.md, SCRIPT.md, KEYFRAMES.md against research/BRIEF.md, the motion system prompt,
SKILL.md and the s2v guide. Severity: **blocker** = will produce a broken or false video; **major** = clearly visible
flaw or rule violation; **minor** = polish. Most severe first.

## Issues

1. **Blocker. S3 (s3-b → s3-d), S5 (s5-c → s5-i). Sub-decks replay on every keyframe their host is on.**
   A sub-deck starts from its first keyframe on every slide whose host element carries it (its clock is that slide's
   hold or mount). `pr-host` is listed as persisting on s5-d…s5-i, so "Build a user picker." retypes from empty six
   times; `ac-host` ("gra") retypes on s3-c and s3-d, `cb-host` ("sta") on s3-d. Only `tabs` was handled.
   *Fix:* use the `tabs-rest` pattern for every typed field: after its typing beat, the same host id carries a
   one-keyframe "rest" sub-deck showing the final text (`prompt-rest.html`, `type-gra-rest.html`,
   `type-sta-rest.html`; caret blink on the rest keyframe only if wanted). The host stays a matched empty box, so the
   switch is invisible.

2. **Blocker. Everywhere a box grows and "then its content enters" (s1-b, s2-a, s3-a, s3-d → s4-a, s4-b, s4-c, s5-c,
   s5-d, s5-i, s6-a, s6-c). Content nested inside matched boxes.** The layout reference places texts and parts inside
   panels ("label at (+24, +20)", "trigger box `p-trig` with text `ss-trig-t`", rows inside `p-pop`, header and
   `tabs` inside `code`, swatches inside `d-sel`, picker texts inside `pk`). In s2v, everything inside a matched
   element is part of it: it is not faded in or out, it **stretches with a box-mode box** (p-pop 560×208 → 640×300
   stretches its rows 1.14 × 1.44), a `data-id` inside it is frozen (`morph-nested-id`), and because A's copy is
   hidden at t0 (swap) anything inside A's box that is not in B's box **vanishes at the first frame** (d-sel's
   swatches in s3-d → s4-a; the source code inside `code` in s5-i → s6-a; "Assign to" etc. if `pk` resizes). "Content
   enters after the box lands" is impossible for children.
   *Fix:* state it as a generator rule: boxes are empty; every text, shape, callout, line and sub-deck host is a
   sibling positioned absolutely in section coordinates (compute positions from the panel's box in code). Then the
   box morphs alone and the content enters, exits or travels on its own.

3. **Blocker (accuracy). S6 (s6-c → s6-d0 → s6-d). The speed claim is attached to the wrong cause, and the approval
   comes after the action.** The brief's claim is "They read the page and work the controls directly, without
   screenshots. *That* makes them more than twice as fast…". The plan puts "And your app decides which actions to
   allow", then zooms *into the allow gate*, then says "*That* makes it more than twice as fast": the viewer hears
   that the permission gate makes it faster. Also in s6-b the picker already selects Grace Hopper, and only in s6-c
   does the gate appear on the connector, so approval visibly happens after the effect.
   *Fix:* s6-b: the connector draws from `setValue` only as far as a hairline gate box on its midpoint (the request
   waits). s6-c: the gate fills blue and its check draws, the connector's second half draws to the picker and the
   picker selects Grace Hopper (secondary, +0.3 s). Then reword s6-d so it names the cause: "Working the controls
   directly makes it more than twice as fast," / "at less than half the cost." Zoom into the connector (the direct
   line), not the gate.

4. **Major. S6 layout vs the cut zoom (s6-c → s6-d0).** A cut zoom scales about the canvas centre, so the target must
   sit at (960, 540). The plan's own layout cannot do that: the code panel covers x 96–1200, the picker trigger is at
   y 360–440, so the connector runs around y 400 and its midpoint falls inside the code panel near x 1000–1240.
   "Put the gate within 40 px of the centre" contradicts "picker texts stay in place" from S5.
   *Fix:* decide the S5/S6 layout from the zoom target backwards: e.g. code panel x 96–880, picker x 1040–1824 with
   its trigger at y ≈ 500–580, so the connector crosses the 160 px gutter at (960, 540). Check it numerically in the
   generator (print the target's distance from the centre).

5. **Major. SCRIPT. Too long for 90 s.** 228 words (recounted) at 150 wpm is 91 s of speech alone. Add the 0.5 s
   opening, the 1.1 s silent zoom beat, the forced pauses in the lists (s3-b/c: 1.7 s beats for ≈0.9 s of speech;
   s5-e/f/g: 1.25 s beats for ≈0.6 s), and the end tail: ≈98–100 s. Kokoro being a little faster is not a plan.
   *Fix:* cut to ≈200–205 words now, not after the first render: drop s5-a ("So how do you build a component?",
   −7, and put the question on screen silently or drop it); s4-a → "UI SDK calls these pieces behaviors." (−7);
   s2-b → "The popup: it opens next to its button." (−6, "stays on screen" stays on screen as the one-liner);
   "With just those three pieces" → "With those three pieces" (−1). See also issue 8, which replaces s4-b.

6. **Major. KEYFRAMES rule "Text never travels or rescales" (all scenes; worst in s2-a, s3-a, s5-i → s6-a).** This
   restriction is unnecessary: text whose words stay the same can keep its `data-id` and travel and scale in a morph
   (uniform scale, anchored on its baseline). Only text whose words change or rewrap crossfades. As planned, the
   Select's rows "Development / Staging / Production" and "Production" fade out at 34 px and fade back in at 48 px in
   s2-a, then the reverse in s3-a: the exploded view loses exactly the continuity it is about. Same for the picker's
   texts if `pk` moves, and for card names.
   *Fix:* keep ids on unchanged text and let it travel with its box (as siblings, issue 2): `ss-r1..3` → the same ids
   at 48 px in S2; the trigger's "Production" too. Keep exit/enter only where the words change (`chip-t`, "Assign
   to" → "Grace Hopper", which should be one id with changed words so it crossfades without a dip: s6-b). Remove the
   generator assertion "no text id changes position or font size" and the BANNED line "text that moves or rescales
   between keyframes" (keep "text that moves while it is being read").

7. **Major. Readability (s5-i, S3, s5-e…h, all panel labels).** The standard is ≥ 28 px for any text and ≥ ~40 px for
   what the narration points at. Violations: the framework tabs are mono 22 px and are exactly what s5-i names
   ("React, Vue, Svelte, Solid, or Web Components"); slot labels AUTOCOMPLETE / COMBOBOX are 24 px and are what
   s3-b/s3-c say; the hero of s5-e…h is one 34 px code token (≈ 220 px wide) in a 1104 px panel, nowhere near 40 % of
   the frame; "PROMPT" 22, "user-picker.ts" 24, "AGENT BRIDGE" 24, "ASSIGN TO" 22, "BUILDING COMPONENTS" 24,
   snapshot and `setValue` 36.
   *Fix:* floor 28 px for every label (the tab row at 28 px still fits: ≈ 670 + 235 px in 1104). In s5-i make the
   framework name the hero (the active tab ≥ 40 px, or a large framework label beside the picker). In s5-e…h show
   the code panel full width (x 96–1824, the picker is not there yet) at 44 px with only the `define…` header and the
   four `create…` lines (abridged with "…", as the brief allows); in s5-i the code lines travel and scale down to
   34 px as the panel narrows and the picker grows out of its right edge (same words, so they can). `setValue(…)` ≥
   40 px.

8. **Major. s4-b. Picture and words disagree, then dead air.** The line lists "keyboard navigation, focus, selection,
   popups, drag and drop, screen reader support" (≈ 4.5 s); the picture adds createRovingFocus, Reorder, Resize,
   Viewport, Virtualizer, all within ≈ 0.85 s (0.6 s morph + 0.24 s stagger). Selection and popups were already shown,
   screen reader support has no card, Resize/Viewport/Virtualizer are never said; then ≈ 3.5 s of nothing.
   *Fix (also covers a missing fact):* replace the line with one from the brief that the picture can show: "Add the
   UI SDK skill to your agent, and it learns them all." (12 words) while the five cards fill in. If the capability
   list is kept, split it into two or three beats whose cards match the words (focus → createRovingFocus, drag and
   drop → createReorder) and do not name what is not shown.

9. **Major (accuracy). s6-d/s6-e. Bars imply measured values.** The blue bars are drawn at exactly 45 % of the grey.
   The brief has no numbers ("use only the homepage summary") and the plan's own BANNED list forbids implied data.
   *Fix:* keep the two bar pairs but make them schematic: a tick at the grey bar's midpoint labelled "½" (mono 28),
   the blue bar stopping visibly short of it, no axis, no other marks. Keep the result labels in the homepage's words
   ("more than 2× as fast", "less than ½ the cost").

10. **Major. Hook (s0, s1-a): the protagonist is a corner label and the opening is small things in a void.** The agent
    is the subject of half the script, but it is a 24 px square plus "AGENT" mono 28 at (96, 108): a corner HUD label
    (banned). s1-a's hero is a 300×72 chip at the top of an empty grid (far below 40 % of the frame), after 0.5 s of
    grid alone (the video's first frame and thumbnail).
    *Fix:* give the agent a body that persists: e.g. a bordered "agent" panel (square, #171717, mono label ≥ 28 px,
    a blinking block cursor via `data-media`) that the `<Select />` chip slides into at hero size, and that S5's
    prompt panel later grows from. Start s0 on a composed frame (the agent panel already there), not the bare grid.

11. **Major. s7-a. A static end card for ≈ 7 s, and the one idea is not called back.** 18 words over a headline that
    arrives whole and does not change, then s7-b. That is the "finished page held while the voice reads it" the
    standards warn against.
    *Fix:* split s7-a in two beats: "U I S D K: a library of behaviors" / "for agents to build and drive the next
    generation of user interfaces." Reveal the headline in two parts on those beats, turn "behaviors" grey → blue on
    its word (not blue from the start), and on the second beat light "build" and "drive" as callbacks (e.g. callout
    squares 1 and 2 from S5 and S6). The three S2 pieces can reassemble beside the wordmark as the final picture.

12. **Major. Ambient `data-media` across several keyframes (S2 `amb-dim-s2` on s2-b…s2-d, S6 `amb-dash-s6` on
    s6-b…s6-c).** A media animation's time 0 is its own slide's hold or mount, so a dash that creeps over three
    keyframes jumps back to its start at every beat. And the dimension lines are `data-draw` shapes: s2v writes their
    `stroke-dasharray`/`-dashoffset`, so a dash animation on them conflicts with the draw (and solid dimension lines
    with ticks are the site's look, not dashes).
    *Fix:* put ambient only where a restart is invisible (a caret or cursor blink with `steps()`, which the plan
    already has) or on one long hold. If the dash stays, put it on a separate copy (as done for the connector) and
    accept/verify the jump in review. Drop the S2 dash creep.

13. **Major. Draw-on, the film's "default entrance", as specified will mostly not show (s1-b, s2-a, s3-b, s4-a, s6-b,
    s6-d).** (a) A shape only draws on if the previous keyframe already has it, same id, at `data-draw="0"`; the plan
    never says so, so most "draws 0 → 1" (dimension lines, leaders, bento frame and rules, slot frames, the
    connector) would simply fade in drawn. (b) A 1 px #ffffff1a stroke drawing on is nearly invisible, so the
    signature entrance reads as nothing. (c) `p-chk` "draws" in s2-c although it has been drawn since s1-b, and
    `p-sel` goes "grey → blue" although it is #0b3d91 in S1. (d) SVG frames that also grow stretch their strokes.
    *Fix:* generator rule: every drawn shape is present on the keyframe before at draw 0 (butt caps, or a cap stub
    shows). Reserve draw-on for strokes that are visible (#303030, #5fa1f3, the blue bars, the connector); persistent
    panel frames are CSS borders on the boxes. Set `p-chk` to draw 0 and `p-sel` to #262626 in s2-a, or drop those
    two moves from s2-c. `vector-effect: non-scaling-stroke` on any drawn shape that also moves.

14. **Major (theme). Blue is not used sparingly.** By s3-d: up to 12 blue callout squares, a blue slot frame, a blue
    "?", blue selections; by s5-h: four blue tokens, four callouts, the active tab, the AGENT square, "agent" in blue.
    The site uses blue for one thing at a time.
    *Fix:* only the current item is blue; earlier callouts turn to a #303030 outline with a muted digit, earlier
    tokens return to ink (or to muted light blue at 50 %). In S3 give the slots one callout row, not three per slot.

15. **Minor (story). s3-d. "A component nobody has thought of yet" is drawn as a colour-swatch grid with a popup:
    that is a colour picker, which is in their component library (Color Picker).** *Fix:* keep it abstract and
    honest: the three piece glyphs (popup box, check, typeahead box) in an arrangement that does not resemble a known
    widget, with the blue "?" as the label.

16. **Minor (pacing and voice). S3 list (s3-b, s3-c) and S5 list (s5-e…g).** Minimum holds of 1.1 s (+0.6 s morph)
    and 0.9 s (+0.35 s) for 2-word lines split the one take with ≈ 0.5–0.9 s pauses inside a flowing sentence, and
    each S3 beat packs a frame draw, the component, a typing sub-deck, three callouts and a dim into 1.7 s (more than
    one hero move). *Fix:* minimums ≈ 0.6 s (S3, enough for the 0.78 s typing from the enter) and 0.5 s (S5); per S3
    slot only the frame + the component + its typing, no callouts.

17. **Minor (sync). s2-d.** "Production" turns blue over the 0.6 s morph, before "pro" has finished typing (0.4 s
    delay + 3 × 0.12 s): the match appears before its cause. *Fix:* `data-delay="0.9"` on `ex-r3` (no travel in this
    beat, so a delay is fine).

18. **Minor (accuracy). Snapshot and picker wording (s6-a, s6-b, s5-i).** `state closed` contradicts the picker,
    whose popup is drawn open; the `open` action is invented (the brief names only an input's `setValue`); "ASSIGN
    TO · 1:1" is an invented label ("1:1" means nothing here; the site's "SELECT · 1:1" was a drawing label). The
    illustrative names are labelled as such in the plan: fine. *Fix:* snapshot lines that match the screen and invent
    nothing but layout: `agent.snapshot()` / `user-picker` / `  actions  setValue`; label the panel "ASSIGN TO" or
    "USER PICKER". Also the bento number order "(site's)" is not in the brief: say "order illustrative" in the plan.

19. **Minor (TTS). Write the narration for the ear now, not after the first render.** The `data-say` text is never
    shown, so respell freely: "UI SDK" → "U I S D K" (s4-a, s7-a); "ui-sdk dot dev" → "U I S D K dot dev"; "combobox"
    → "combo box"; "typeahead" → "type-ahead"; "listbox" (if spoken) → "list box"; "Vue" → "View"; "Svelte" →
    "Svelt". Check "Select" (heard as the verb) on the first render; if it is unclear, say "a dropdown" once in s1-a.
    Good: no code names (`createPopup`, `setValue`, WebMCP, AGENTS.md) are spoken.

20. **Minor (accuracy, wording). s5-b and s1-c / s3-a.** On screen "You don't. Ask your agent." while the voice says
    "You don't. You ask your agent.": make them identical (the site's words are "You don't. Ask your agent.").
    "And only a Select." and "With *just* those three pieces" strengthen the site's argument; "only" is acceptable as
    the hook's framing, "just" should go.

21. **Minor. s6-c `source: "agent"` label.** A second entrance in the gate's beat that the words don't mention.
    *Fix:* drop it.

22. **Minor. End hold (s7-b).** `data-duration="3.2"` is the minimum hold *including* the spoken line (≈ 2.4 s), so
    only ≈ 1.4 s stays still after the voice, not the 3 s the spec wants. *Fix:* ≈ 5 s.

23. **Minor. S4 → S5 whip.** "Read left to right like scrolling the site": a site scrolls vertically. Either use
    `move-up 0.45 ease=expo.inOut` (scroll) or state a different cause for move-left (next chapter, sideways).

24. **Minor. Bento card names.** "createRovingFocus" / "createVirtualizer" at Geist Mono 38 are ≈ 388 px against
    ≈ 384 px of a 432 px cell with 24 px padding: overflow. Use 20 px padding or 36 px type.

25. **Minor (implementation). The beat table's "incoming transition" column.** s2v reads `data-transition` from the
    *outgoing* section, so the generator must write each row's transition on the previous keyframe (s1-a's morph on
    s0, s6-d0's zoom on s6-c, s7-a's zoom on s6-e) while `data-take` stays on s1-a. Say so in the generator rules.

## Keep

- The arc: problem (only a Select) → insight (the pieces) → payoff (any component) → name and scale (behaviors, 50+)
  → you ask, it builds → it uses it → the site's tagline. One idea, cleanly argued, almost all in the site's words.
- The exploded-view engineering drawing with numbered blue callouts, and the "?" pieces flying out to become bento
  cards: real "object becomes the next world" transitions with causes.
- Grow-from-cause chains (chip → Select, prompt → code → picker), the count-up from the 8 cards to "50+", the
  `tabs-rest` → `tabs-cycle` swap trick.
- Theme fidelity: #0a0a0a, Geist / Geist Mono, square corners, 10 %-white hairlines, uppercase mono labels, the
  real `definePrimitive` code, the site's demo names (Grace Hopper, Development / Staging / Production).
- One `data-take`; cut zooms with `power2.inOut` / `expo.inOut`, each into a new shot; four transition kinds; no
  delays on travelling elements; no code names in the narration; six effects, at most one per beat.
