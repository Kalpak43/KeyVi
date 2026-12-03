---
name: s2v-motion-design
description: Plan and build motion-designed explainer videos with s2v. Use before writing any deck or generator - the shot spec, the timing tables and the s2v recipes for camera moves, entrances, emphasis and transitions.
---

# Motion design with s2v

s2v gives you poses (keyframes) and draws the in-betweens. Everything a motion designer does maps onto a few mechanisms:

| You want | In s2v |
| --- | --- |
| An object to persist, travel, resize, recolour | The same `data-id` on consecutive keyframes + `morph`. This is your main tool |
| A camera move (push in, pan, pull out, follow) | Wrap the world in one element and change its CSS `transform` (`translate(...) scale(...)`) between keyframes; morph with `ease=power2.inOut`, 0.8–1.2 s. Two ways: (a) nothing inside changes during the move: give the wrapper a `data-id` (e.g. `cam`) and its children ride along; (b) things inside change during the move too: give the wrapper NO `data-id` and give the elements inside their own ids; each travels to its new camera-space place, so the whole picture moves as one camera. (A wrapper with a `data-id` freezes the ids inside it: only the outermost matched element morphs) |
| Grow from a point / emerge from its cause | In the previous keyframe put the element (same `data-id`) at the cause's position with width/height ~0 (or `transform: scale(0.05)`); morph grows it. `data-ease="expo.out"` |
| Slide in from where it comes from | Previous keyframe: the element at its origin (off-canvas edge, inside its parent, under the thing that produced it); next keyframe: its place |
| Draw on (lines, edges, arrows, underlines, outlines, paths) | SVG shape with `data-draw="0"` then `"1"` on the next keyframe |
| Dim the context / spotlight the hero | Keep the context matched and lower its `opacity` (0.35–0.6) or move it to a muted colour in the next keyframe; the hero stays at full strength |
| Grey-to-ink / state change | Same `data-id`, different `color` / `background-color`: the morph blends in OKLab |
| Type on, count up, tick, pulse in place | A sub-deck (its own keyframes, `cut` between them, `data-loop` for loops) in an empty host element |
| Ambient life during a hold | ONE subtle `data-media` CSS animation (a slow gradient drift, a sheen across the hero), or the camera creeping 1–2% over the hold. Never on everything |
| Rotation | `data-animate="spin 6"` |
| Overlap / stagger | `data-stagger="0.06"` on the parent of a group; `data-delay="0.12"` on a secondary element |
| Ease per element | `data-ease="expo.out"` (arrivals), `"power3.in"` (on exiting elements), `"back.out"` (playful physical objects only) |
| Whole-shot changes | `zoom-in` / `zoom-out` (`amount=`, `cut`), `move-left/right/up/down` (`ease=expo.inOut` for a whip), `fade`, `cut` |

## The shot spec (write it before the generator)

```
GOAL:   the one thing the viewer must remember
LOOK:   neutrals + 1 accent (hex), type family, shape language, background (NOT a dark navy void by default)
MOTION: signature ease, durations quick/standard/slow, default entrance, transition kinds (3–5)
SHOTS:  one line each: [time] hero · hero's move · what the viewer reads/hears · sfx · handoff to the next shot
BANNED: the generated defaults you will avoid (see the system prompt); add any you catch in review
```

Then the beats per shot, each with its narration line and the state that changes.

## Timing tables (film scale, 30 fps)

| Move | Duration | Ease |
| --- | --- | --- |
| Small element arrives (label, dot, chip) | 0.3–0.45 s | expo.out / power3.out |
| Hero arrives / grows | 0.5–0.8 s | expo.out |
| Element moves across the frame | 0.6–0.9 s (longer travel = longer) | power2.inOut |
| Camera push / pan | 0.9–1.4 s | power2.inOut |
| Exit | 40–50% of its entrance | power3.in (or just let unmatched elements fade) |
| Whip to the next shot | 0.3–0.45 s | move-* with ease=expo.inOut |
| Zoom through into a detail | 0.5–0.7 s | zoom-in amount=2–3 cut ease=power3.in |

| Rhythm | Value |
| --- | --- |
| Something new on screen | every 2–4 s |
| Text hold (silent beat) | 0.5 s + 0.3 s per word |
| Pause before a payoff | 0.3–0.75 s |
| Stagger: list items / words | 0.04–0.08 s / 0.06–0.12 s; whole group under 0.5 s |
| Secondary reacts after the hero | +0.1–0.2 s, 50–70% of its travel |

With narration the voice sets holds; your job is to make sure every line has its one picture change at its start and nothing else competes.

## Recipes for transitions with a cause

- **Object becomes the world:** a small element in shot A (a node, a card, a dot) has the same `data-id` as a full-frame panel in shot B; morph 0.7–0.9 s, `data-ease="expo.out"`. Shot B's contents enter after it lands (`data-delay` 0.2–0.3).
- **Camera into a detail:** shot A shows the whole diagram; shot B keeps it (same ids) inside the `cam` wrapper, scaled 1.8–2.5x and translated so the detail fills the frame. Pull back out the same way.
- **Colour flood:** a circle in the accent colour, size 0 at the cause point in A, covering the frame in B (morph 0.5 s, power2.inOut); B's content enters on top.
- **Zoom through:** `zoom-in 0.6 amount=2.5 cut ease=power3.in` from a frame centred on the target.
- **Whip:** `move-left 0.35 ease=expo.inOut` between two shots that share nothing.
- **Match cut:** a `cut` where the hero sits at the same position and size in both shots.
- **Dip:** only between chapters: `fade 0.5` through a keyframe of plain background colour.

## Generator pattern for directed motion

- Keep a `cam` state per beat (translate x/y, scale) and compute it from the hero's position: `cam_for(hero_box, zoom)` centres the hero at the zoom you want.
- Keep a style state per element: `role in {hero, support, context, hidden}` → size, colour, opacity. A beat is: which element is the hero now, the camera, and what changed.
- Compute layouts from the structure (graph positions, grid columns), never type pixel positions per keyframe.
- Before rendering, print the shot list you implemented and the per-beat hero, and check it against your spec.

## Review checklist (per render)

1. One focal point per beat, at least 40% of the frame or clearly the only thing that moves/is bright?
2. Can you tell where to look within half a second on every tile of the contact sheet?
3. Any element that pops in or out without a cause, or vanishes and reappears instead of travelling?
4. Any shot that is a static slide with text for more than 4 s? Any frame with two competing moves?
5. Are there 3–5 transition kinds, each with a cause? Are entrances varied?
6. Is any banned default present? Name it and remove it.
