# kv reference

`kv` is a Python library (one file, standard library only) for writing an explainer or motion video as a program.
You describe **objects** in a world and **beats**, each a moment of the video: one narrated line plus the actions on
screen. `v.build()` writes an s2v deck (`deck.html`, one keyframe per beat), `beats.json`, and a CHECK report.

```python
from kv import *
v = Video("short", look=Look(bg="#0B1020", ink="#EAF0FF", accent="#FFB020", font="Space Grotesk"), music="curious pulse")
A = array([20, 70, 40])
v.beat("You're hunting for forty.", show(A))
v.beat("So you check every box.", travel(Dot(at=A.slot(0)), along=[A.slot(0), A.slot(2)]))
v.build()
```

**Shapes are yours.** The layouts (`tree`, `graph`, `array`, `bars`, `plot`, `code`, `stack`) are helpers that place
ordinary objects for you. They are not a required shape. A video can be loose objects at your own coordinates, or
pure type with `animate`, or your own `Html` and `Svg`. Narration and scenes are optional too.

## Groups (parts that belong together never come apart)

- A group compiles to **one element**; its parts sit inside it. Moving it can never split it.
- Groups you get for free: a shape and its `label=` (a tree or graph node, an array cell, a `Pill`), and a bar with its
  value number. `Group(a, b, ...)` binds anything else, e.g. `Group(node, tag)` or a card made of a Rect, an Icon and a Text.
- **Motion is the group's.** `move`, `travel`, `swap`, `shake`, `move(scale=)`, layout re-flow and the camera move the
  whole group, even when you name one part: `move(T["28"].label, to=p)` moves the node so that the label lands on `p`.
  `animate`/`spin` on the group (or a labelled shape) act on all of it.
- **Looks are the part's.** `style`, `count`, `type`, `pulse` and `animate` on a part change that part, inside its
  group: colours, text, size, opacity and appearing or leaving parts play frame by frame with the group's morph.
- **Taking a part out is explicit:** `ungroup(x)` (or `g.remove(x)`) and from the next beat `x` moves on its own;
  `g.add(x)` joins. Both are continuous: the part starts from exactly where it was drawn. `Group(...)` of a part that
  already belongs to something takes the whole thing (its root); to move one part across, `ungroup` it first.
- `g[i]`, `len(g)`, iteration give its objects. Layouts and `row`/`col`/`grid` return plain collections, not groups:
  their objects stay independent.
- CHECK reports an accidental split: something left away from its rest pose at the end of a hold before a morph (an
  `animate()` whose last keyframe is not at rest), or a group part animated away from its group. Fix it with
  `to{transform:none}` or `ungroup` + `move`.

## Escape hatches (use them freely)

- `Html(markup, at=(0,0), w=600, h=300, css="")`: your own HTML in a box. It is a real object: it keeps its
  identity, follows the camera and takes every verb. `css` goes into the deck's stylesheet. A CSS `animation` inside
  the markup plays during the hold.
- `Svg(markup, at, w, h, viewbox=None)`: SVG children drawn in a viewBox (default `0 0 w h`), scaled to w x h. Also a real object.
- `Image("assets/photo.png", at, w, h, radius)`: an uploaded image, cover-cropped. A real object.
- `animate(obj, "from{...} to{...}", dur=1, at=0, ease=..., loop=False, start="hold"|"enter")`: free CSS
  `@keyframes` on any object, for kinetic type, promo moves and wiggles. Animate transform, translate, scale, rotate,
  opacity, filter, colour, clip-path or background-position. Do not animate width, height, left or top.
  Animating letter-spacing or font-size works, but s2v's fast renderer refuses it and the render falls back to the
  slower Hyperframes renderer. Use `scale` instead.
- `Look(css="...")` and `Video(css="...")`: raw CSS added to the deck, for gradients, `@font-face` rules or
  class rules used by your Html.
- `Text("a *b*")`: `*word*` paints the word in the accent colour (`Text(accent="accent2")` picks another role).
- `v.beat(..., transition="fade 0.4")`: any s2v transition string, used as given.

## Video, scenes, beats

`Video(format="short"|"long"|"square"|(w,h), look=Look(), music=None, voice=None, target=None, fps=30, silent=None,
sfx=True, ambient=True, zoom_max=None, css="")`
- short = 1080x1920 (safe area: top 12%, bottom 23%, sides 8%), long = 1920x1080, square = 1080x1080.
- `music`: a mood prompt for the music bed. `voice`: a voice id or name. `target`: the seconds you want; CHECK compares.
- `silent=True` (or the env var `KV_SILENT=1`): no audio attributes; beats get estimated durations instead.
- `sfx=False` turns off the automatic sound effects (a swoosh on scene cuts). `ambient=False` stops the idle drift.

`v.scene(name=None, transition=None, keep=None)` starts a scene. Without `keep`, the world is cleared and the
first beat enters with `transition` (default `"zoom-in cut"`). With `keep=obj|[objs]|Group`, those objects carry over
and the scene morphs into the next. Short names: `cut fade zoom-in zoom-out "zoom-in cut" "zoom-out cut" push-left
push-right push-up push-down whip morph`, or a full s2v string such as `"zoom-in 0.6 amount=1.5 cut ease=expo.inOut"`.
If you never call scene(), the video has one scene, "main".

`v.beat(say=None, *actions, hold=None, sfx=None, transition=None)` is one keyframe.
- `say`: the narration line. The beat lasts as long as the line takes to say. Keep it to about 6–14 words and make
  the picture show the line (not repeat it as text).
- A beat with no `say` (or `say=None`) is silent and lasts `hold` seconds (default: enough for its animations).
  You may also pass actions first: `v.beat(show(x), move(y, by=(0,100)))`.
- `actions`: verbs, lists or tuples of verbs (lists flatten), or `[]`.
- `hold`: the shortest time the keyframe stays after its transition. `sfx`: a preset or a prompt (`"pop"`,
  `"whoosh"`, `"ding"`, `"thud"`, `"click"`, `"swoosh-soft"`, `"prompt: glass clink"`), or `"none"`.
- `transition`: overrides the computed one into this beat.
- Between beats, kv picks the transition itself. A camera change gets a morph of 1 s; moves get 0.8 s, entrances
  0.7 s, style and focus changes 0.5 s, anything else 0.35 s.

`v.build(path="deck.html")` writes the files and prints, in order: the `fonts for render: [...]` line, a summary,
the CHECK table, the toolbox line and a problem list.

## Look

`Look(bg, ink, muted, accent, accent2, accent3=None, surface=None, line=None, good, bad, font="Inter", head=None,
mono="JetBrains Mono", hand="Caveat", weight=700, body=500, stroke=5, radius=18, texture=None, halo=True, css="")`
- Every colour argument anywhere takes a role name (`"accent"`, `"muted"`, `"surface"`…) or a hex colour.
  `mix(a, b, t)` blends two.
- `font` is for body text and `head` for titles (it defaults to `font`). `mono` is for code and `hand` for `write()`.
  `weight` and `body` are the head and body weights. Any Google font name works.
- `texture`: `dots`, `grid`, `lines`, `glow`, `vignette`, or a list of them. `halo`: a soft bg-coloured glow behind text.

## Objects

Every object is a Python object. **Its identity is its identity on screen**: the same object in two beats morphs.
`at` is a point `(x, y)` in world px with (0, 0) at the centre, or an object (its centre), or `"top"`, `"bottom"`,
`"center"`. With `screen=True` it is in screen px relative to the safe area's centre and the camera ignores it (use it
for captions and counters that must stay put). Objects start hidden; `show()` brings them in.

- `Text(text, at, size="body", color="ink", weight=None, font=None, align="center", width=None, screen=False, halo=None, z=None, opacity=1, accent="accent")`.
  `size` is `hero|title|body|label|small` or px. Short: hero 168, title 96, body 60, label 48, small 40.
  Long: 150/84/52/40/34. `font` is `head|body|mono|hand` or a family name. `width` wraps the text.
- `Circle(r, at, fill="surface", stroke="line", width=4, label=None, size="label", color="ink")`. Its label text is `.label`.
- `Rect(w, h, at, fill, stroke, width, radius, label, size, color)`, `Pill(text, at, fill, color, size)`,
  `Dot(at, r=16, color="accent", glow=True)` (drawn above everything), `Icon(name, at, size=140, color)`; `ICONS` lists the names.
- `Line(a, b, color="line", width=None, head=False, dash=False, bend=0, gap=None)` and `Arrow(a, b, ...)`. `a` and `b`
  are points or objects. Ends are clipped to the objects' outlines and follow them when they move.
- `Path(points, color, width, closed=False, smooth=False, fill=None, dash=False, head=False)`.
- `Group(*objs)` binds objects into one (see Groups; `g.add`, `g.remove`, `ungroup(x)`) and `around(target, pad=16, stroke="accent")`, a box around something.
- `obj.copy(at=None)` is a new object with the same look. `obj.at` and `obj.box` give its position now.

## Layouts (helpers)

They return a collection whose parts are ordinary objects (nodes and cells are groups with their labels). Changing a layout (`T.add`, `B.set`, `S.push`) re-lays it out,
and the next beat morphs every part to its new place.
- `tree(spec, node=None, at=(0,0), gap=None, level=None, binary=None, edge=None, root=None)`. `spec` is
  `{"50": ["30", "70"], ...}`. `T[key]` is a node (a Circle), `T.edge(a, b)` a Line, `T.path(a, ..., z)` a route for
  travel. Also `T.add(key, parent, side=)`, `T.remove(key)`, `T.parent(k)` and `T.depth(k)`.
- `graph(nodes, edges, layout="layered"|"circle"|"grid"|{key: (x,y)}, node=None, at, gap, directed=False, edge=None, direction=None)`.
  `G[key]`, `G.edge(a, b)`, `G.path(...)`, `G.label(a, b)`, `G.place(positions)`.
- `array(values, at, cell=None, index=True, fill, stroke, color, size="label", gap=0, vertical=False, tall=None)`.
  `tall` makes the cells taller than wide (wide than tall for a column). On a Short, 6+ cells read better with `vertical=True`.
  `A[i]` is a cell (its value text is `A[i].label`), `A.idx[i]` an index, `A.slot(i)` a point (also one past the end).
- `bars(values, labels=None, at, w, h, top=None, color="accent", gap=None, values_on=True)`. `B[i]` is a bar and
  `B.set(i, v)` an action.
- `plot(fn=None, x=(0,10), y=(0,10), at, w, h, color, axes=True, samples=48, xlabel=None, ylabel=None, points=None)`.
  `P.pt(x, y)` gives a world point, `P.curve(fn)` adds a Path and `P.dot(x, y)` adds a Dot.
- `code(src, at, size="label", color="ink", lang=True)`. `C[i]` is line i (1-based), `C.token(i, "x")` a box,
  `C.mark(i, j=None)` an action that moves a highlight bar.
- `stack(at, w=300, h=90, gap=12, up=True)`. `S.push(label)` returns the new box, `S.pop()` the removed one.
- `row(*objs, gap=40, at)`, `col(*objs, gap=30, at)`, `grid(objs, cols=3, gap=30, at)` place objects you made.

## Verbs (actions inside a beat)

Verbs that play in time take `at=`, a delay in seconds into the beat's hold: show, hide, move, style, draw, erase,
travel, pulse, count, type, write, shake, animate, split, copy and swap. The rest (focus, flow, spin, camera) act on the whole beat.
- `show(*objs, how="auto"|"pop"|"rise"|"grow"|"fade"|"draw"|"type"|"write", frm=None, at=0, stagger=None, sfx=None)`.
  `frm=obj` grows the objects out of another object. `stagger` is seconds between parts. Lines draw on by default.
- `hide(*objs, to=None, how="fade"|"shrink"|"drop"|"erase", at=0, stagger=0)`. `to=obj` flies the objects into it.
- `move(obj, to=None, by=None, scale=None, at=0)`. Labels, groups, lines and layouts follow (a part moves its group).
- `style(*objs, fill=, stroke=, color=, width=, opacity=, size=, text=, label=, r=, w=, h=, radius=, weight=, dash=)`.
  `style(line, color=..., sweep=True|"start"|"end", dur=0.9, ease="inout")` runs a colour (or width) change along
  a line or path from its start (or end) instead of fading it; only `color` and `width` can sweep.
  A changed `text` never overlaps itself: the old text fades out fast (expo.out) while the new one fades in late (power3.in, from 30% unless the camera moves); at worst they share about 5% opacity.
- `focus(*objs, dim=0.22)` dims the rest of the world until `undim()` or the next focus. What shows up during a
  focus belongs to it.
- `draw(*lines, at=0, stagger=None, dur=None, ease=None)` draws lines and paths on. `erase(*lines, at=0, dur=None,
  ease=None)` undraws them. With `dur` or `ease` ("inout", "out", "in", "linear") the stroke draws on its own
  clock during the hold; without them it draws with the transition.
- `travel(obj, along, dur=None, at=0, ease="inout"|"out"|"in"|"linear", sfx=None, draw=None)` moves the object during the
  hold along points, objects, a Line or Path, or `T.path(...)`. It stays where it ends: that end is its place in this
  beat and later ones (a part travels its whole group, the part following the route). `draw=[lines]` (or `True`
  when `along` is a Line or Path) draws those lines behind it: the drawn tip is under the object in every frame
  (same times, same ease), each line starting when the object reaches it.
- In a camera move everything rides the camera: lines leaving fade on their nodes' new places, things entering come
  in from where they would have been, and a delayed exit or draw happens after the move, in place.
- `flow(*lines, n=3, speed=1, color=None, on=True, reverse=False)` streams dots along lines from now on.
- `pulse(*objs, loop=False, color=None, at=0)` sends a ring out (looping while the beat lasts if `loop`).
- `count(text, to, frm=None, dur=None, at=0, fmt="{}")` makes the number in a Text roll to `to`. Integers only.
- `type(text, text=None, at=0, cps=None)` types it on. `write(text, at=0, dur=None)` writes it on with a pen wipe
  (use `font="hand"`).
- `spin(obj, period=4.0, ccw=False)` turns it from now on (`period=0` stops). `shake(obj, at=0, strength=14)`.
- `animate(obj, keyframes, ...)` takes free CSS (see the escape hatches).
- `split(obj, into)`: the object breaks into placed objects. `copy(obj, to=)`: a copy comes out (`.new` is the copy).
  `swap(a, b)`: they trade places along arcs.
- `camera(fit=objs|box, zoom=None, center=None, pad=0.06)` frames from now on (the rule is applied again each beat).
  `camera()` goes back to auto framing.

**Auto camera.** Every beat the camera fits the visible world objects into the safe area, minus bands taken by screen
text at the top or bottom. It only moves when something leaves the frame or the picture fills less than 55%, so it
does not twitch. It zooms in at most `zoom_max` (2.4 by default).

## CHECK

```
CHECK  #  sec  words fill minpx verbs
CHECK  4  3.7s  2w  71%  38px camera draw show
```
- `sec` is the estimated length of the beat (narration at about 2.75 words/s, plus its transition).
- `words` counts words on screen. Numbers in a diagram do not count; aim for 8 or fewer.
- `fill` is the area of the box around everything visible, as a share of the safe area. `band` is the widest
  empty strip (horizontal or vertical) across the safe area. `minpx` is the smallest text after the camera.
- `toolbox` counts how often the motion tools were used, and the scene transitions.
- `problems` lists text smaller than the minimum (Short: body 44, label 34; long: 40/30), text off the frame or
  overlapping other text, anything in the unsafe margins, a picture covering under 45% of the safe area (type-only
  beats pass when the type spans 75% of the width or height), an empty strip over 35%, an empty frame, more than 8 words on screen, on-screen text repeating the
  narration, a beat where nothing changes, and a length far from `target`. Fix them and build again.

`beats.json` (`{version, canvas, target, beats:[{n, slide, scene, say, verbs, focus:[x,y,w,h], words, minText}]}`)
is what the reviewer and the platform read to map frames back to your beats.

## Limits

- Errors are `KvError` with the fix in the message. Unknown style keys, layouts and transitions all raise one.
- An element's look does not change during its hold except through `travel`, `count`, `type`, `write`, `pulse`,
  `flow`, `spin`, `shake` and `animate`. Everything else changes between beats, as a morph.
- In the s2v renderer, a keyframe's animations start from their first frame. During the transition into a keyframe,
  its counters and entrances show their start state; a traveller is held where its route starts.
- A group whose text changes (or moves inside it) draws that text from an attribute, so s2v's own layout check does
  not see it as text; kv's CHECK still measures it.
- Text width is estimated from a Helvetica table. Very wide or narrow fonts can be off by about 10%.
- Html, Svg and Image content is not checked for size or overlap. Keep text in it at least as big as the minimums.
- `count` rolls integers only (`fmt` adds text around the number). Use `type` for words.
- One video per program; `build()` once.
