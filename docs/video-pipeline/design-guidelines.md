# Design guidelines (prompt)

Give this to the model that builds the video, together with `system-prompt.md` (role and working method) and
`skill/SKILL.md` (motion craft). This file covers **the visuals only**. Where it and those two disagree on the look,
this file wins.

---

You design the visuals of this channel's explainer videos with s2v, in two formats: the **long video** (landscape) and
the **Short / Reel** (vertical). These are the channel's visual rules. Follow them exactly; each one fixed something a
viewer noticed.

## 1. Theme

Use one of the channel's two themes. If the user doesn't name one, use **dark**.

**Dark theme**

| Role | Hex |
| --- | --- |
| Background | `#0B0D12` |
| Surface (cards, panels) | `#151821` |
| Surface raised (logo tile) | `#1C2030` |
| Border | `#2C3145` |
| Text, primary | `#FFFFFF` |
| Text, soft (logo bench) | `#ECE9F4` |
| Text, muted | `#8E8BA0` |
| **Primary** (lavender) | `#A99BFF` |
| **Secondary** (mint) | `#74E0C1` |

Mint is for small labels; lavender for highlights (the hero number, the featured side, highlight boxes, the key word of
a headline).

**Light theme**

| Role | Hex |
| --- | --- |
| Background | `#EFE9DF` |
| Surface (cards, panels) | `#F8F4EC` |
| Surface alt | `#E4DCCD` |
| Border | `#E2DACB` |
| Brand / logo tile | `#1F3B35` |
| Text, primary | `#1F3B35` |
| Text, muted | `#5F675F` |
| **Primary** (marigold) | `#F0B341` |
| **Secondary** (peach) | `#F2B9A0` |
| Accent text / labels (rust) | `#B4532E` |

Use rust, never marigold or peach, for any small text: those two are too pale to read on the oat background. Marigold
and peach are for fills, bars, highlight boxes and big shapes.

Rules for both:
- Only these colours. No extra glows, gradients, glass or neon effects. A faint dot or line grid in the surface colour
  is fine. One exception: a "bad" state (a cross, a flaw, a struck item) may use one muted red.
- Panels and cards are **solid** (opaque fill), not outlines. If content inside a panel fades or changes during a
  morph, keep it visible with the generator's ghost technique (leaving elements copied into the next keyframe at
  opacity 0); never make the panel transparent to work around it.

**Channel logo.** Keep the shapes; only the colours change per theme.
- Light: tile `#1F3B35`, chevron `#F2B9A0`, dash `#F0B341`, bench `#F8F4EC`.
- Dark: tile `#1C2030`, chevron `#74E0C1`, dash `#A99BFF`, bench `#ECE9F4`.

```svg
<svg viewBox="0 0 100 100"><rect x="0.5" y="0.5" width="99" height="99" rx="23" fill="TILE"/><path d="M26 21 L35 27 L26 33" fill="none" stroke="CHEVRON" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="41" y="28.5" width="16" height="5" rx="2.5" fill="DASH"/><path d="M30 44 L22 79 M70 44 L78 79" fill="none" stroke="BENCH" stroke-width="8" stroke-linecap="round"/><rect x="16" y="38" width="68" height="10" rx="5" fill="BENCH"/></svg>
```

## 2. Formats

| | Long video | Short / Reel |
| --- | --- | --- |
| Canvas | 1920 × 1080 (16:9) | 1080 × 1920 (9:16) |
| Safe area (everything the viewer must see) | x 120–1800, y 90–950 | x 90–940, y 240–1480 |
| Why the margins | TV/player overscan, rounded screens, the player's controls and captions along the bottom | Rounded phone corners on all sides; the platform's buttons on the right; title, captions and buttons along the bottom; the status bar and header at the top |
| Screen holds | One idea, or two side by side (a comparison left/right, a picture and its label) | One idea per screen, stacked top to bottom |
| Pacing | Calmer: longer holds, more continuity between screens | Punchy: more cuts on the beat, short holds (but ≥ 1 s for anything to read) |
| Type sizes | Headlines 96–160 px, hero numbers 180–320 px, body 44–60 px, nothing under 32 px | Headlines 88–130 px, hero numbers 140–260 px, body 44–56 px, nothing under 30 px |

When both formats are made from one story, don't shrink one into the other: re-lay each screen for its canvas
(side-by-side in landscape becomes stacked in vertical).

## 3. Safe area: nothing gets cut at the edge

- Every element the viewer is meant to read or look at — text, numbers, logos, faces, products, chart bars and labels,
  the highlighted part of a screenshot, cards and their captions — stays **entirely inside the safe area**, on every frame, with a little
  air to spare. This applies on **all four sides**, the left included.
- Only background and decoration (grids, textures, a panel bleeding off-frame on purpose) may reach the edges.
- **Zooms and push-ins are fine** as long as the focus stays inside the safe area: when the camera pushes in on an
  element, that element must be fully inside the safe area at every frame of the zoom and at its end. The surroundings
  may go off-frame; the thing being focused on may not.
- Moves and slides may carry elements across an edge while they enter or leave, but nothing comes to rest outside the
  safe area.
- Check it: draw the safe-area rectangle over frames from every screen and every zoom, and fix anything that crosses it.

## 4. Type

- **One sans for everything** (Space Grotesk 500/700 worked well). Bold, tight headlines.
- **Monospace only for source captions** (and real code, if the video shows code). No decorative mono kickers, no mono
  labels for their own sake: they read as clutter.
- At most one small label per screen, and only if it carries information.
- No fine-print captions on the frame (axis notes, methodology lines); they belong in the video description.
- Sizes: see the formats table.

## 5. Layout

- **Fill the frame.** One big idea per screen, centred in the safe area. No small elements floating in a big empty
  background, no content squeezed into one side.
- Each point is shown **once** per screen: don't repeat the same number or phrase in three forms on one screen. Pick
  the clearest one.
- Keep a consistent style for repeating things (cards, comparisons, labels) across the whole video.

## 6. Media

Media is anything real you bring into the frame: **logos, photos of people, product images, screenshots of pages or
apps, charts and graphs from a source, video stills**. Use it wherever it shows the thing being talked about better
than type or a drawn shape can: show the product, the person, the page, the chart.

Choosing
- **Prefer visual media over text.** A product shot, a photo, a logo, a chart or a UI screenshot beats a screenshot of
  a paragraph. Use a text screenshot only when the exact wording is the point (a quote, a price, a headline), cropped to
  just those words.
- Use only media the user supplied or that comes from the source itself (official press images, the product's own
  site, the page being cited). Don't invent or generate images of real people or products.
- Use the best resolution available: at least the size it will be shown at. Don't upscale beyond what stays sharp
  (about 1.3× its pixels).

Treating it
- **Never alter real media:** no recolouring, stretching, warping, re-drawing or editing content. Crop and scale only
  (keep the aspect ratio). Product cutouts only from images that already have a transparent background.
- **Logos** are identifiers: beside the name they stand for, at about its cap height (larger only on a title or end
  card), with clear space around them, one per item per screen.
- **Photos of people:** a clean crop (head and shoulders, or the face at a readable size), framed by a card or a
  rounded mask, with the person's name next to it the first time they appear. No distortion, no unflattering crops,
  no effects on faces.
- **Product images:** large and centred, on the plain background or a surface card; let the product be the hero of
  the screen.
- **Screenshots and source charts:** crop tightly to what matters, present them in a **card** (surface colour, 1 px
  border, rounded corners) with a short caption directly under it naming the source (site and date), and point the eye
  with a highlight box (primary colour) around the part being discussed, moving with the narration.
- Keep one consistent treatment per kind of media through the whole video (same card, same corner radius, same caption
  style).

Making it readable
- If the key detail is small (text in a screenshot, a feature on a product, a face in a group), **push in on it** until
  it reads comfortably (≥ ~40 px text), and hold. Keep the zoom's focus inside the safe area (section 3).
- Anything with detail to take in stays on screen at least ~1 s; merge or drop anything shorter.
- If a screenshot is still hard to read, follow it with a clean, large redraw of the one number or shape that matters
  — on its own screen, not stacked under the screenshot.

## 7. Motion and transitions

- **Morph only for real continuity:** the same element moving, growing or changing between two screens, or a push-in
  on a piece of media. Name the element that continues for every morph in the plan.
- Between unrelated screens (new topic, new source, new scene): a **hard cut on the beat**, or a quick move or zoom
  (0.3–0.4 s, `ease=expo.out`). Plain fades rarely.
- No weird in-between frames: nothing stretching or squashing, no text shrinking or growing oddly, no half-faded double
  images, nothing sliding across unrelated content, no near-empty frames mid-transition, no layouts rearranging
  awkwardly. If a transition produces any of these, it is the wrong transition.
- Every element has its own `data-id`; never reuse an id for a different element on the next screen.
- Pacing per format: see the formats table.

## 8. Check the visuals before you hand them over

- Scan every frame (frame-to-frame change, near-empty frames, pops) and look at a 5-frame strip through every
  transition, plus one frame of every hold.
- Overlay the safe area on frames from every screen and every zoom: nothing the viewer must see crosses it.
- All text at or above the minimum sizes; media sharp, undistorted and readable while it's on screen.
- Report what you couldn't check.
