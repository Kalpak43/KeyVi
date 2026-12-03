# Review decisions (REVIEW-plan.md)

| # | Sev | What I did |
| --- | --- | --- |
| 1 | blocker | Every typed field switches to a one-keyframe `*-rest.html` on the same host id after its typing beat (prompt, gra, sta). type-pro and fw do not persist. |
| 2 | blocker | Generator rule 1: boxes are empty; all content is a sibling in section coordinates. Tokens inside code lines are inline-block spans in an unpainted line wrapper. |
| 3 | blocker | s6-b: the line draws only to an outline gate (request waits). s6-c: the gate turns blue, the line completes, the picker selects Grace Hopper (+0.5 s). s6-d now says "Working the controls directly makes it more than twice as fast," and the zoom centres on the line's second half, not the gate. |
| 4 | major | S6 layout solved from the zoom target: bridge x 96-780, picker x 1140-1824, trigger y 500-580, line part 2 x 908-1172 at y 540; the generator prints the target's distance from (960, 540). |
| 5 | major | Script cut to 206 words (s5-a silent on screen, s4-a short, s2-a/s2-b/s4-c/s1-b/s6-b trimmed, "just" removed). |
| 6 | major | Dropped "text never travels" (also the coordinator's correction): Select rows, trigger text, code lines and picker texts keep their ids and travel/scale; changed words crossfade under one id (`ptt`). |
| 7 | major | Floor 28 px everywhere; slot labels 28; code 44 px full width during the token beats; framework name 56 px in the picker; `setValue` 40 px; snapshot 36 px. |
| 8 | major | s4-b replaced by "Add the UI SDK skill to your agent, and it learns them all." while the five cards fill in. |
| 9 | major | Bars are schematic: a "½" tick on the grey bar, the blue bar stopping short of it, no axis, labels in the homepage's words. |
| 10 | major | The agent has a body: a 432x792 panel with a blinking cursor, on screen from frame 0; the chip slides into it; it returns in S3 holding the three pieces; S5's prompt grows out of the word "agent". |
| 11 | major | End split into s7-a ("behaviors" blue) / s7-b (lines 2-3, "build" and "drive" blue) / s7-c (buttons, url, 5 s hold). Not done: reassembling the S2 pieces beside the wordmark (would crowd the end card). |
| 12 | major | Removed the S2 dash creep and the S6 travelling dash. Ambient = steps() blinks only (agent cursor, carets), whose restart is invisible. |
| 13 | major | Rule 3: every drawn shape is on the previous keyframe at draw 0, butt caps, non-scaling stroke; only visible strokes draw; panel frames are CSS borders; `pchk0` goes to draw 0 and `psel` to #262626 in s2-a. |
| 14 | major | One blue thing at a time: callouts go to #303030 outlines, tokens back to ink, one travelling code callout, no per-slot callouts in S3, card numbers blue only on landing. |
| 15 | minor | "?" component is abstract (input glyph, selection bar, popup glyph, joined by lines). |
| 16 | minor | Minimum holds 0.6 s (S3) and 0.5 s (S5); S3 beats have no callouts. |
| 17 | minor | `r3` turns blue with `data-delay 0.9`. |
| 18 | minor | Snapshot: `agent.snapshot()` / `user-picker` / `actions setValue`; panel label "USER PICKER"; bento order marked illustrative. |
| 19 | minor | `data-say` respelled (U I S D K, type-ahead, combo box, list box, View, Svelt). |
| 20 | minor | Voice and screen both "You don't. Ask your agent."; "just" removed; "only" kept in the hook. |
| 21 | minor | `source: "agent"` dropped. |
| 22 | minor | End hold 5.0 s. |
| 23 | minor | S4 -> S5 is `move-up` (scroll). |
| 24 | minor | Card names 36 px, 20 px padding. |
| 25 | minor | Rule 4: transitions on the outgoing section. |

# Render review (REVIEW-render.md, v3 -> v4)

| # | Sev | What I did |
| --- | --- | --- |
| 1 | blocker | Done. `B()` maps the background colour to transparent; agent, chip, triggers (`pt0`, `pt`), code/bridge panel `cdp`, slots, bento cells, callouts and the strip are transparent outlines on both keyframes. The code callout `cm` is a blue outline with a blue digit. Not fixed: `dchk` under the `d-sel` selection bar at the s4-a flight (it stays selection blue). |
| 2 | major | Done. Pieces land in cards 01-03 (order marked illustrative); all eight cards complete from s4-a (unlearned at 0.3); content grouped at +24/+68/+116 in 220 px cards; the band below holds the skill strip: s4-b1 types `npx skills@latest add vercel-labs/ui --skill ui-sdk`, s4-b2 lights the five cards in reading order, s4-c turns the strip into the counter. |
| 3 | major | Done. Boxes always render before text (stable sort in the section builder), so `psel` no longer covers "Production". |
| 4 | major | Done. +25 words of content: the s4-b split, s6-a2 "It sees every component, and the actions it can take." (snapshot revealed on the words), the s5-a question spoken; s1-b min hold 1.0; s6-e minimum 2.8 -> 2.0. |
| 5 | major | Done. In s2-d the popup and "Production" stay at full opacity. |
| 6 | minor | Done. fw delay 2.1 s, 0.2 s per name. |
| 7 | minor | Done. s1-b min hold 1.0. |
| 8 | minor | Done. In s2-a the popup is parked at height 0 (rows at 0); in s2-b it opens. |
| 9 | minor | Done. s6-b: `setValue`, the line and the gate wait 0.5 s. The snapshot beat added under #4 also fills the stretch. |
| 10 | minor | Partly. The agent panel dims to 0.5 during s3-b to s3-d; slot text stays 30 px (bigger inputs would need a new slot layout). |
| 11 | minor | Done. The agent panel is a transparent hairline panel. |
