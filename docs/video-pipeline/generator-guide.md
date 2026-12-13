# Writing gen.py

You make the video by writing ONE Python 3 program, `gen.py`, that writes the deck: `deck.html`, plus any
`subdecks/*.html`, CSS or SVG files it needs, with plain `open(path, "w")` at the paths the deck uses. The platform runs
it (standard library only, no network, no processes, 30 s), checks the deck, adds the fonts and the sound, and renders
it. Nothing is imposed on how you write it: design the helpers that suit this video. The s2v guide (the last part of
these instructions) is the exact reference for every attribute named below.

## The deck

```html
<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="fonts/fonts.css"><style>/* your CSS */</style></head><body>
<main data-deck data-width="1920" data-height="1080" data-fps="30" data-background="#F6F7FB" data-music="calm pulse">
  <section data-slide data-duration="2" data-transition="morph 0.6">…</section>
  <section data-slide>…</section>
</main></body></html>
```

- A `<section data-slide>` is a keyframe: it holds for `data-duration` seconds, then plays its `data-transition` into
  the next one. The canvas is the size in the request; position things absolutely in canvas pixels.
- Fonts: link `fonts/fonts.css` and name every Google Font the CSS uses in generate's `fonts`
  (e.g. `[{"family": "Inter", "weights": [500, 700]}]`). Never write font files.
- The user's uploads are in the workspace at `assets/<name>`: reference them by that path.

## Motion: pick the tool for the job

| You want | Use |
| --- | --- |
| Continuous motion on a timeline: words that blur in, overshoot and settle, things that keep drifting during a hold, staggered arrivals, a path, a camera push, any easing | **Media**: CSS `@keyframes` on elements inside a `data-media` element. s2v plays them on the video's clock, frame-exact. One slide can carry a whole sequence (set its `data-duration` to the timeline's length). |
| Something that persists and changes place, size or colour between states (a diagram that builds, a layout that rearranges, a title that becomes a header) | **Morph**: the same `data-id` on consecutive slides, `data-transition="morph 0.6"`; `data-delay`, `data-stagger`, `data-ease` per element. |
| A line, arrow or outline that draws itself | `data-draw` on an SVG shape ("0" on one slide, "1" on the next, morph between). |
| A spin | `data-animate="spin 4"`. |
| Something with its own clock inside a box (a loop, typing, a counter, a mini chart) | A **sub-deck**: a small deck file linked with `data-subdeck` from an empty host element. |
| A change of scene | `cut`, `fade`, `move-left/right/up/down`, `zoom-in/out` transitions. |
| A ready-made effect from the platform's library | `data-effect="name"` (and `data-effect-params='{…}'`), from the effects catalogue below. |

Mix them freely: a morph deck can have media animations on any slide; a media timeline can sit on several slides.
A media animation's time 0 is the first frame of its slide's hold (`data-media-start="enter"`: the frame the slide
appears). Animate children of anything s2v itself moves (morph-matched elements, `data-animate`), never the element.
Motion only happens where you put it: a slide with no media animation and no transition into it is a still picture for
its whole hold.

## A pattern that works: one timeline per element

When the brief describes motion second by second (kinetic type, a product reveal), write a tiny helper that turns
timed poses into one `@keyframes` per element on a single timeline, and reuse presets built on it:

```python
T = 5.0                      # the timeline's length (the slide's data-duration)
css, n = [], [0]
def track(stops):            # stops: (t, ease to next pose, changes); state carries over
    n[0] += 1; k = f"k{n[0]}"; st = dict(x=0, y=0, s=1, o=1, b=0); fr = []
    for t, ease, ch in stops + [(T, "linear", {})]:
        st.update(ch)
        fr.append(f"{t / T * 100:.3f}%{{transform:translate({st['x']}px,{st['y']}px) scale({st['s']});"
                  f"opacity:{st['o']};filter:blur({st['b']}px);animation-timing-function:{ease}}}")
    css.append(f"@keyframes {k}{{{''.join(fr)}}}")
    return f"animation:{k} {T}s linear both"
EXPO = "cubic-bezier(.16,1,.3,1)"
def arrive(t, d=.4):         # hidden, then scales in with blur and settles
    return [(0, "linear", dict(o=0, s=1.4, b=14)), (t, EXPO, {}), (t + d, "linear", dict(o=1, s=1, b=0))]
word = lambda txt, x, y, stops: f'<div class="w" style="left:{x}px;top:{y}px;{track(stops)}">{txt}</div>'
body = word("Turn", 760, 500, arrive(0.0)) + word("Books", 1000, 500, arrive(0.5))
# ...then: <section data-slide data-duration="5"><div data-media>{body}</div></section>, with css in <style>
```

Presets you might write: `arrive`, `clear` (fade and shrink away), `slide` (move to make room), `drift` (keep shrinking
or moving slowly for the rest of the hold), `pop` (springy overshoot). Sound lines up with it: `data-sfx="whoosh 1.1"`
on the slide plays at 1.1 s.

## Layout

- Compute positions from the content; never guess them per frame. Text width is roughly 0.55 × font size per character
  for a typical sans (bold a little wider); give text boxes an explicit width when things sit side by side.
- Keep what the viewer must read inside the safe area: 5% margins in a long video; in a Short (1080×1920) the top 12%,
  bottom 23% and sides 8% are covered by the player's buttons and captions.
- Text at least 32 px on a 1080 px tall canvas (30 px in a Short); a text that starts in a box fits inside it.
- One focal point at a time, big; fill the frame (see THE ESSENCE OF MOTION GRAPHICS).

## Timing

- Without narration a slide lasts its `data-duration` plus the transition out of it, and the video lasts the sum. A
  single media slide lasts exactly its `data-duration`. Check the length in the render result against the request.
- With narration the voice sets the timing: narrated keyframes have no `data-duration` (a value there is a minimum),
  each keyframe's transition starts as its line starts, and it stays until its line ends.

## Sound

- Narration: `data-say="<the line>"` on each narrated keyframe, `data-take` on the first keyframe of each take (a
  scene). About 150-178 words a minute. `data-voice` only when the user asks for a voice (`list_voices`).
- Effects: `data-sfx="<name> [delay s]"` on a slide or an element: pop, whoosh, click, tick, ding, success, error, rise,
  drop, type, count, snap, slide, swoosh-soft, or `prompt: <words>`. At most one per change; not every beat.
- Music: one `data-music="<mood>"` on `<main data-deck>` (e.g. "calm pulse", "curious pulse").
- The render result has one audio line; you never need to listen. Follow the request's audio settings exactly.

## Storyboard drafts: beats.json

When you build a storyboard as a draft, also write `beats.json`: a JSON list with one time in seconds per numbered
beat, in order, the moment that shows that beat best (e.g. `[0.3, 0.8, 1.6, 2.3]`). The platform takes the storyboard's
frames at those times. Without it, it uses the middle of each slide's hold (fine when each beat is one slide). A
narrated video's timing comes from the voice, which the preview leaves out, so there beats.json is ignored: give each
numbered beat its own slide.

## Working

- First call: `generate {code: <the whole program>, note, fonts}`. Every later change: `generate {edits, note, fonts}`
  (exact replacements; never resend the whole program). `render: false` only builds and checks.
- Print one summary line from the program (slides, seconds).
- Look at the contact sheet every render returns; use `contact_sheet` (mode "range" for one stretch) and `get_frames`
  to check a transition, small text or an arrival in detail. Fix what is clearly wrong, all at once.
