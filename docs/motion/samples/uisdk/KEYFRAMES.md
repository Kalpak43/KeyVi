# UI SDK: keyframes (implementation spec, revised after review)

1920x1080, 30 fps, deck `data-background="#0a0a0a"`, `data-music="calm minimal electronic, soft pulse, focused"`,
`data-voice="af_heart"`. Fonts (via `fonts`): Geist [400, 500], Geist Mono [400, 500]. One `data-take` on s1-a.
`data-say` = SCRIPT.md's respelled line.

## Generator rules
1. **Boxes are empty.** Every text, shape, callout, line and sub-deck host is an absolutely positioned sibling in
   section coordinates, computed from its panel's box. A box morphs alone; content enters, exits or travels alone.
2. **Text:** unchanged words keep their id and may travel and scale (uniformly). Changed words: same id (crossfade,
   e.g. `ptt` "Assign to" -> "Grace Hopper") or exit + enter. Coloured tokens inside a line are inline-block spans
   with their own ids in an unpainted line wrapper.
3. **Draw-on:** a drawn shape is on the previous keyframe with the same id at `data-draw="0"`; butt caps;
   `vector-effect: non-scaling-stroke`. Only visible strokes draw (blue lines, checks, bars).
4. **Transitions** are written on the OUTGOING section (the table's "in" column of row N goes on row N-1).
5. **Delays/staggers** only on elements that do not travel in that beat (entrances, colour changes).
6. **Sub-deck hosts** that persist past their typing beat switch to a one-keyframe `*-rest.html` (same host id).
7. **Blue** on one thing at a time; previous items return to ink / #303030.
8. Print: beats, words, and the zoom target's distance from (960, 540).

## Layout reference
- **Agent panel** (S1, S3): box `ag` (96, 216, 432x792) #171717; `ag-l` "AGENT" mono 28 muted (128, 244); prompt mark
  `ag-p` ">" mono 36 muted (128, 936); blinking block cursor `ag-cur` (156, 940, 20x36; data-media, steps blink).
  S1: chip `sp` (box #262626, border #ffffff26) at (136, 556, 352x112) with `chip-t` "<Select />" mono 48 white.
  S3: three piece chips `ak1..3` (128, 300/384/468, 368x64) + `akt1..3` mono 28 white: createPopup,
  createSelection, createTypeahead.
- **Slots** (S1-c, S3): 588x384 cells A (624,216) B (1236,216) C (624,624) D (1236,624); boxes `sa..sd`
  (#0a0a0a, dashed #ffffff26 when empty, solid #303030 when built); labels `la..ld` mono 28 muted at (+24, +20):
  SELECT, AUTOCOMPLETE, COMBOBOX, "?".
- **Select** (ids shared by big, small and exploded): panel `sp`; label `sl`; trigger box `pt0` + text `st`
  "Production" + chevron `pch0`; popup box `pp0` + rows `r1..r3` Development/Staging/Production; selection box
  `psel` (#0b3d91) behind row 3; check `pchk0` (#5fa1f3).
  Big (s1-b): panel (624,216,1200x600), pad 40, trigger 104 tall Geist 52, rows 100 tall Geist 48.
  Small (s1-c, S3): slot A, pad 24, trigger 64 tall Geist 30, rows 64 tall Geist 30.
- **Exploded** (S2), panel `sp` (96,96,1728x912). Columns x0 = 160 / 880 / 1400.
  1 popup: trigger (160,220,640x96) Geist 44, popup (160,340,640x300) rows 96 tall Geist 44.
  2 selection: `psel` (880,412,440x96) + `pchk0`; second bar `psel2` (880,524) + `pchk2` (enter s2-c).
  3 typeahead: box `pta` (1400,220,384x112), host `ta-host` (1424,236,336x80) -> type-pro.html.
  Leaders `le1..3` (#5fa1f3, 2 px; vertical at x0+28 from the piece's bottom to y 720), callouts `co1..3`
  (x0, 720, 56x56) + digit `co1..3t` mono 30, names `n1..3` mono 40 (x0, 796), one-liners `d1..3` Geist 28 muted
  (x0, 856, wraps in the column): "Opens next to its button and stays on screen." / "Pick one or many, with
  Shift and Ctrl like a file manager." / "Type a few letters to jump to an item."
- **Built slots** (S3): B autocomplete: input `ai` (+24,+72,540x64), host `ac-host` (+40,+80,508x48), popup `ap`
  (+24,+148,540x84), selection `as` + "Grace Hopper" `ar` + check `ack`. C combobox: input `ci` (+24,+72,460x64),
  button `cbn` (+492,+72,72x64) + chevron `cch`, host `cb-host`, popup `cp3` rows Development/Staging/Production
  (`cr1..3`), selection `cs3` on Staging. D: abstract: input glyph `d-ta` (+32,+66,220x56) with caret `dcar`,
  selection bar `d-sel` (+32,+166,220x56) #0b3d91 + `dchk`, popup glyph `d-pop` (+284,+96,260x150); joining
  lines `dl1`, `dl2` #303030; "?" label grows to mono 64 #5fa1f3.
- **Bento** (S4): cells k = 1..8 at (96+432c, 216+300r, 433x301), c = (k-1)%4, r = (k-1)//4. Box ids: card 2 =
  `d-ta`, 3 = `d-pop`, 4 = `d-sel`, others `cb<k>`. Content: number `cn<k>` mono 28 (+20,+20); name `cm<k>`
  mono 36 white (+20,+150); line `cd<k>` Geist 28 muted (+20,+200, width 392, 2 lines). Order (illustrative,
  as on the homepage bento): 01 createRovingFocus, 02 createTypeahead, 03 createPopup, 04 createSelection,
  05 createReorder, 06 createResize, 07 createViewport, 08 createVirtualizer, each with its brief one-liner.
  Title `bt` "Behaviors" Geist 84 (96, 92). Counter strip box `cs` (96,840,1728x168) from (96,816,1728x0); host
  `cnt` (136,852,360x144) -> count.html; label `cl` "BEHAVIORS, BUILT FOR YOUR AGENTS" mono 28 (560, 906).
- **Workspace** (S5): question `hq` Geist 96 (96,300) + label `l5` "HOW YOU BUILD COMPONENTS" mono 28 (96,236);
  answer line (96,430) spans `ha1` "You don't. Ask your" + `ha2` "agent." #5fa1f3. Prompt `pr` (96,96,1728x144)
  #171717, `prl` "AGENT" (128,112), host `pr-host` (128,154,1600x64) -> prompt.html / prompt-rest.html.
  Code `cdp` (96,288,1728x720), `cpl` "user-picker.ts" mono 28 (136,312); 7 code lines at x 136, y 380 + 76i,
  Geist Mono 44, muted, tokens white:
  `const userPicker = definePrimitive({` / `  name: "user-picker",` / `  api: (context) => {` /
  `    const change = createChange(context)` / `    const popup = createPopup(context, …)` /
  `    const listbox = createListbox(context, …)` / `    const selection = createSelection(context, …)`.
  Travelling callout `cm` 52x52 #2466c3 + digit `cmt` at the line's end + 24.
  s5-i: code panel (96,288,864x720), lines at Geist Mono 28 (x 116, y 380 + 48i); picker `pk` (1000,288,824x720)
  from (1824,288,0x720); framework host `fw` (1032,312,760x150) -> fw.html; trigger `pt` (1032,500,760x80)
  + `ptt` "Assign to" Geist 36 muted + chevron `pch`; popup `pp` (1032,596,760x244), rows `pr1..3` Geist 36
  "Ada Lovelace / Alan Turing / Grace Hopper" (illustrative names; Grace Hopper from the site demo).
- **Bridge** (S6): code panel -> (96,96,684x912) with `bl` "AGENT BRIDGE" (136,128); snapshot `sn1..3` mono 36:
  `agent.snapshot()` (white), `user-picker`, `  actions  setValue` (muted) at y 300/360/420. Picker -> (1140,96,
  684x912), `pkl` "USER PICKER" (1172,128), trigger (1172,500,620x80), popup (1172,596,620x244). `sv`
  `setValue("Grace Hopper")` mono 40 #5fa1f3 at (136,516). Line part 1 `k1` (736->836, y 540), gate `gate`
  (836,504,72x72) outline #303030 -> #2466c3, check `gck` white, label `gl` "allow" mono 40 (812,424), line part 2
  `k2` (908->1172, y 540): crosses the canvas centre (zoom target). Selection `ps` row 3 (1178,758, 0 -> 608 x76),
  check `pck`.
- **Benchmark** (s6-d0..e): rows top = 280 / 620: header `bh` TIME / COST mono 28 muted; grey bar `g` (560 -> 1760,
  top+80, 40 px #262626, label "BROWSER TOOLS"); blue bar `b` (560 -> 1060, top+150, 40 px #2466c3, label
  "UI SDK AGENT BRIDGE" white), half tick `t` at x 1160 (#a1a1a1, 2 px) labelled "½"; result `res` Geist 48 at
  (1200, top+122): "more than 2× as fast" / "less than ½ the cost". No axis, no other numbers.
- **End**: `wm` "UI SDK" mono 28 (96,96); headline Geist 84 lines at y 300/400/500: "A library of " + `hw`
  "behaviors"; "for agents to " + `hb` "build" + " and " + `hd` "drive"; "the next generation of user
  interfaces." Buttons `bd` (96,700,340x88) white + `bdt` "Read the Docs" black; `bc` (460,700,340x88) #2466c3
  + `bct` "Copy Prompt"; `url` "ui-sdk.dev" mono 44 muted (860,718).

## Sub-decks (transparent; fonts `../fonts/fonts.css`)
| File | Host | Keyframes (cut) | Start |
| --- | --- | --- | --- |
| type-pro.html 336x80 | `ta-host` s2-d | "" p pr pro, 0.12 s, Geist Mono 48, caret after the last char; caret blinks only on the last | enter 0.4 |
| type-gra.html / type-gra-rest.html 508x48 | `ac-host` s3-b / s3-c..d | "" g gr gra, 0.1 s, Geist 30 / rest: "gra", no caret | enter 0.3 / hold |
| type-sta.html / type-sta-rest.html 428x48 | `cb-host` s3-c / s3-d | "" s st sta / rest "sta" | enter 0.3 / hold |
| count.html 360x144 | `cnt` s4-c | 08 16 24 32 40 50+, 0.1 s, Geist 96 | enter 0.35 |
| prompt.html / prompt-rest.html 1600x64 | `pr-host` s5-c / s5-d..i | "Build a user picker." letter by letter 0.05 s, Geist Mono 44, caret after; blink on the last / rest: text only | enter 0.35 / hold |
| fw.html 760x150 | `fw` s5-i | tab row (mono 28, active box `tb` #2466c3 morphs 0.2 s under REACT, VUE, SVELTE, SOLID, WEB COMPONENTS) + big name Geist 56 below; holds 0.5/0.35/0.35/0.35 | enter 1.2 |

## Beats ("in" = transition into this beat, written on the previous section)
| id | in | min hold | hero move | sfx |
| --- | --- | --- | --- | --- |
| s0 | — | 0.5 (silent) | Composed: grid, agent panel with cursor, chip parked off-canvas left (-440, 556) | — |
| s1-a | morph 0.7 expo.out | | chip `sp` + `chip-t` slide into the agent panel | — |
| s1-b | morph 0.8 expo.out | | `sp` grows from the chip into the big Select panel; `chip-t` exits; Select content enters (delay 0.2) | swoosh-soft |
| s1-c | morph 0.8 power2.inOut | | Select (box + texts, same ids) steps back into slot A; empty dashed slots B-D + labels enter (delays 0.06/0.12/0.18) | — |
| s2-a | morph 1.0 power2.inOut | | `sp` grows to full frame; pieces fly to their columns (rows travel and grow 30->44 px); agent and slots exit; `psel` to #262626, `pchk0` to draw 0; `pta` and leaders (draw 0) enter | snap |
| s2-b | morph 0.6 expo.out | | `le1` draws, `co1` (blue) + digit, `n1`, `d1` enter; pieces 2-3 dim to 0.4 | — |
| s2-c | morph 0.6 expo.out | | piece 2 to 1, piece 1 to 0.4, `co1` -> outline; `psel` -> #0b3d91, `pchk0` draws; `psel2` + `pchk2` enter; `le2`, `co2`, `n2`, `d2` | — |
| s2-d | morph 0.6 expo.out | | piece 3 to 1, piece 2 to 0.4; `le3`, `co3`, `n3`, `d3`; type-pro; `r3` -> #5fa1f3 (delay 0.9) | — |
| s3-a | morph 1.0 power2.inOut | | pieces fly back into the small Select in slot A (`r3` back to ink); exploded-only parts exit; agent panel + piece chips enter; dashed slots B-D enter | — |
| s3-b | morph 0.5 expo.out | 0.6 | slot B solid; autocomplete enters; type-gra; slot A dims 0.55 | — |
| s3-c | morph 0.5 expo.out | 0.6 | slot C solid; combobox enters; type-sta; slot B dims | — |
| s3-d | morph 0.6 expo.out | | slot D solid; abstract pieces enter; "?" grows to 64 px blue; slot C dims | — |
| s4-a | morph 1.0 power2.inOut | | `d-ta`, `d-pop`, `d-sel` fly and grow into cards 02/03/04; everything else exits; the five empty cells and title enter; cards 02-04 content enters (delay 0.3), numbers blue | — |
| s4-b | morph 0.6 expo.out | | five cards' content enters in reading order (delay 0.06 x i); numbers 02-04 to muted; strip `cs` at 0 height | — |
| s4-c | morph 0.6 expo.out | | bento dims 0.45; `cs` grows out of the bento's bottom; count.html; `cl` enters | tick 0.35 |
| s5-a | move-up 0.45 expo.inOut | 1.0 (silent) | question + label | whoosh |
| s5-b | morph 0.6 expo.out | | answer line enters; question dims 0.45; `pr` parked at 0 size under "agent." | — |
| s5-c | morph 0.8 expo.out | | question/answer exit; `pr` grows out of "agent."; prompt.html types; `cdp` parked at 0 height at the prompt's bottom | type 0.35 |
| s5-d | morph 0.8 expo.out | | `cdp` grows out of the prompt; label + 7 code lines enter (delay 0.04 x i); prompt-rest | — |
| s5-e | morph 0.35 expo.out | 0.5 | createPopup -> blue; `cm` digit 1 at its line | — |
| s5-f | morph 0.35 expo.out | 0.5 | createListbox -> blue (popup back to ink); `cm` travels, digit 2 | — |
| s5-g | morph 0.35 expo.out | 0.5 | createSelection; digit 3 | — |
| s5-h | morph 0.35 expo.out | | createChange; digit 4; `pk` parked at 0 width at the code panel's right edge | — |
| s5-i | morph 0.9 power2.inOut | | code panel narrows, code travels and scales to 28 px, tokens back to ink, `cm` exits; `pk` grows out of the code panel's right edge; picker content enters (delay 0.3); fw.html | — |
| s6-a | morph 0.8 expo.out | | prompt, code, `cpl` exit; code box -> bridge (up to y 96); picker box -> (1140..), its texts travel; `bl`, `pkl` + snapshot enter (delay 0.05 x i); `k1` at draw 0 | — |
| s6-b | morph 0.7 expo.out | | `sv` enters; `k1` draws to the gate; outline gate enters; `k2`, `gck`, `pck` at draw 0, `ps` at 0 width | — |
| s6-c | morph 0.6 expo.out | | gate -> blue, `gck` draws, `gl` enters; `k2` draws (delay 0.2); picker reacts (delay 0.5): `ptt` -> "Grace Hopper" white, `ps` grows, `pck` draws | click 0.6 |
| s6-d0 | zoom-in 0.6 amount=2 cut power2.inOut | 0.5 (silent) | benchmark: headers, grey bars, labels, ticks; blue bars at draw 0 | — |
| s6-d | morph 0.9 expo.out | | TIME blue bar draws; `res1` enters (delay 0.4) | — |
| s6-e | morph 0.9 expo.out | | COST blue bar draws; `res2` enters (delay 0.4) | — |
| s7-a | zoom-out 0.7 amount=1.6 cut expo.inOut | | wordmark + line 1 ("behaviors" blue) | — |
| s7-b | morph 0.7 expo.out | | lines 2-3 enter ("build", "drive" blue); "behaviors" to ink; buttons parked at 0 width | — |
| s7-c | morph 0.6 expo.out | 5.0 | buttons grow from their left edges, labels and url enter (delays 0.06-0.2); "build"/"drive" to ink | — |
