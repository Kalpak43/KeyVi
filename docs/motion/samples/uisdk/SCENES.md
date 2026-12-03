# UI SDK: shot spec (revised after review)

```
GOAL:   Don't hand your agent components; hand it the pieces (behaviors), and it builds any component, then uses it.

LOOK:   Background #0a0a0a (deck and sections). Hairline grid 1px #1b1b1b every 96px (element "grid", every keyframe,
        never changes). Neutrals: ink #fafafa, muted #a1a1a1, panel #171717, fill #262626, frame #303030.
        Hairlines 1px #ffffff1a; inputs 1px #ffffff26. ONE blue, for ONE thing at a time: #2466c3 (current callout,
        primary button, active tab, allow gate, result bars), #5fa1f3 (current code token, connector, accent word,
        "?"), selection fill #0b3d91 (the site's selection colour, used only as selection).
        Geist 400 (headlines -0.045em), Geist Mono 400/500 (labels uppercase +0.12em, names, code).
        Floor 28 px for every text; >= 40 px for what the narration points at; headlines 84-96 px.
        Radius 0. Square bordered panels; numbered callout squares 56 px; leader lines; dimension-free.
        Layout: 96 px margins, asymmetric, left-anchored.

MOTION: Signature ease expo.out (arrivals, growth, draw-on); power2.inOut for travel (pieces apart/back, panels
        resizing). Durations quick 0.35 / standard 0.6 / slow 0.9-1.0 s.
        Default entrance: GROW FROM CAUSE (a box grows out of the thing that produces it); also slide in from origin,
        draw-on (only visible strokes: blue connector, leaders, checks, bars), type-on, colour change, count-up.
        Text with unchanged words travels and scales with its piece (same id); changed words crossfade (same id) or
        exit/enter. All boxes are empty; every text/shape/host is a sibling in section coordinates.
        Transitions (4 kinds): morph (most seams), move-up whip (S4->S5, a scroll), zoom-in cut (S6 into the
        benchmark), zoom-out cut (S6 -> end).

SHOTS (about 90 s; exact times come from the voice):
  [0-7]    S1 HOOK. The AGENT panel (left column) is on screen from frame 0, cursor blinking. A <Select /> chip slides
           into it; the chip grows out of the agent into a big Select; the Select steps back into one of four slots,
           three of them empty and dashed. sfx swoosh-soft.
  [7-19]   S2 EXPLODED VIEW. The Select grows to fill the frame and comes apart into three pieces; one numbered
           callout per line: createPopup, createSelection (bars turn to selection blue, checks draw),
           createTypeahead ("pro" types, then "Production" lights). sfx snap.
  [19-27]  S3 RECOMBINE. The pieces fly back into the Select's slot; the agent returns holding the three pieces; slot by
           slot an autocomplete ("gra"), a combobox ("sta") and a "?" component appear; built slots dim.
  [27-38]  S4 THE LIBRARY. The "?" component's three pieces fly out and become cards 02/03/04 of the behavior bento;
           the other five fill in as the skill line is spoken; the bento dims and a counter strip counts to "50+".
           sfx tick. Whip up.
  [38-61]  S5 YOU ASK, IT BUILDS. "How do you build a component?" (silent) / "You don't. Ask your agent."; the prompt
           panel grows out of the word "agent" and types "Build a user picker."; the code panel grows out of it;
           createPopup, createListbox, createSelection, createChange light one per word (one travelling callout);
           the panel narrows and the picker grows out of its right edge while the framework label steps
           REACT -> WEB COMPONENTS. sfx whoosh, type.
  [61-80]  S6 IT USES IT. The code panel becomes the agent bridge (agent.snapshot()); setValue("Grace Hopper")
           draws a blue line toward the picker that stops at a gate; the gate turns blue (allow), the line
           completes and the picker selects Grace Hopper. Cut zoom into the line -> two schematic bar pairs (time,
           cost): blue bars stop short of the half mark. sfx click.
  [80-90]  S7 END. Cut zoom out to the site's headline, revealed in two parts ("behaviors" blue, then "build" and
           "drive" blue); then the buttons grow and ui-sdk.dev arrives; 5 s hold.

BANNED: glow, neon, particles, gradients other than the grid; glass; rounded corners; a second accent; KPI tiles and
        three-cards-in-a-row; centred everything; one entrance everywhere; text moving while it is being read; dense
        small text behind a headline; corner HUD labels; endless pulsing; back.out on UI; delays/staggers on
        travelling elements; data-media spanning keyframes (only blinks, which restart invisibly); numbers or
        names not in the brief (illustrative picker names are marked as such).
```

## Scenes

### S1 Hook [0-7]
- **Purpose:** the problem: an agent given a finished component can make only that component.
- **Hero:** s1-a the chip entering the agent; s1-b the Select growing out of the agent (1200x600, 62% of width);
  s1-c the Select stepping back into slot A while three empty dashed slots appear.
- **Camera:** locked. **Into S2:** morph 1.0 power2.inOut: the Select grows to fill the frame and its pieces fly apart.

### S2 Exploded view [7-19]
- **Purpose:** a component is a set of behaviors; name the three.
- **Hero:** one piece per beat (others dim to 0.4), its callout blue; earlier callouts become #303030 outlines.
- **Into S3:** morph 1.0 power2.inOut: the pieces fly back into the small Select in slot A; the agent panel slides
  back in with the three pieces as chips.

### S3 Recombine [19-27]
- **Purpose:** the payoff: the same pieces make many components.
- **Hero:** the slot being built (frame dashed -> solid, component enters, its typing plays); built slots dim to 0.55.
  No per-slot callouts (blue stays on one thing).
- **Into S4:** morph 1.0 power2.inOut: the "?" component's three pieces fly and grow into bento cards 02/03/04.

### S4 The library [27-38]
- **Purpose:** name the concept, the skill and the scale.
- **Hero:** s4-a the three landing cards (numbers blue); s4-b the other five filling in, reading order; s4-c the
  counter strip growing out of the bento's bottom edge, counting to "50+".
- **Into S5:** move-up 0.45 expo.inOut (scroll down the page) + whoosh.

### S5 You ask, it builds [38-61]
- **Purpose:** you ask; the agent composes behaviors into a new component in your framework.
- **Hero:** question, answer, prompt typing, code panel growing out of the prompt, one token per word (44 px code,
  full width), the picker growing out of the code panel with the framework label (56 px) stepping.
- **Into S6:** morph 0.8 expo.out: the prompt leaves; the code panel's box stays and becomes the agent bridge.

### S6 It uses it [61-80]
- **Purpose:** the agent drives the UI directly, under the app's control; that is what makes it faster and cheaper.
- **Hero:** snapshot; the line drawing to the gate (the request waits); the gate approving and the line completing,
  the picker reacting; then the bars. Layout is solved backwards from the zoom: the line's second half crosses the
  canvas centre (960, 540).
- **Into S7:** zoom-out 0.7 amount=1.6 cut expo.inOut: pull back to the homepage hero.

### S7 End [80-90]
- **Purpose:** the one idea in the site's words; the next step.
- **Hero:** headline line 1 with "behaviors" blue; lines 2-3 with "build" and "drive" blue (callbacks to S5, S6);
  the buttons and ui-sdk.dev. Still for 5 s; the music fades.
