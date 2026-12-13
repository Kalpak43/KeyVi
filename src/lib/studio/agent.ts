import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import { messages } from '@/db/schema';
import type { MessageRow, StoredAnnotation, StoredEvent, StoredUsage } from '@/db/schema';
import { db } from '../db';
import * as s2v from '../s2v';
import { annotationImages, cropRegion, describeAnnotations, outlineImage, spanLegend } from './annotations';
import { buildContactSheet, sheetLegend } from './sheet';
import { getVersion, latestVersion } from '../projects';
import { getProvider, type LlmProvider } from './llm';
import { effectsCatalogue, generatorGuide } from '../generator-guide';
import { getObjectOrNull, keyOfPublicUrl, putObject } from '../storage';
import type { LlmMessage, LlmPart, LlmToolResultPart, LlmUsage } from './llm/types';
import { claimForRun, createAssistantMessage, getMessage, listMessages, optionsOf, requeue, setPickedVersions, steerToQueue, takeSteer, updateMessage } from './messages';
import { audioLine, parseStoryboard, storyboardText, SUBMIT_STORYBOARD } from './storyboard';
import type { BeatMark, RequestOptions, Storyboard } from './types';
import { executeTool, GEN_TOOLS, summarise, TOOLS, type ToolOutcome } from './tools';
import { GENERATOR_HELP } from '../generator';
import { CRAFT_MARK, videoCraft } from '../video-craft';
import { addUsage, emptyUsage } from './usage';
import { defectLines, reviewOutput, type ReviewSubject } from './review';
import { Workspace } from './workspace';

const MAX_TURNS = 40;
const FAILED_NOTE = 4;
const FAILED_STOP = 6;
/** Reviews of the output per phase (draft, build): a review with problems sends one fix request, except the last. */
const REVIEW_ROUNDS = 2;
const MAX_HISTORY_MESSAGES = 16;
const MAX_HISTORY_CHARS = 2500;
const FLUSH_MS = 700;

// ---------------------------------------------------------------- registry
interface LiveRun {
  controller: AbortController;
  messageId: number;
}
const g = globalThis as unknown as { __s2vStudioRuns?: Map<string, LiveRun> };
const runs = (): Map<string, LiveRun> => (g.__s2vStudioRuns ??= new Map());

export const isRunning = (projectId: string) => runs().has(projectId);

export class RunConflictError extends Error {}
export class NoProviderError extends Error {}

/** Assistant messages still `running` with no live run (server restarted or hot-reloaded) are marked failed. */
export async function reconcileInterrupted(projectId: string): Promise<void> {
  if (runs().has(projectId)) return;
  await steerToQueue(projectId);
  await db()
    .update(messages)
    .set({ status: 'failed', error: 'interrupted by a server restart', updatedAt: new Date() })
    .where(and(eq(messages.projectId, projectId), eq(messages.role, 'assistant'), eq(messages.status, 'running')));
}

export async function cancelRun(projectId: string): Promise<boolean> {
  const live = runs().get(projectId);
  if (!live) {
    await reconcileInterrupted(projectId);
    return false;
  }
  live.controller.abort();
  await updateMessage(live.messageId, { status: 'cancelled', error: 'cancelled by the user' });
  return true;
}

// ------------------------------------------------------------------ prompt
const PREAMBLE = `You are the video author inside KeyVi Studio, a web editor where a user makes and edits videos by prompting. You turn HTML slide decks into MP4 videos with the s2v tool: you write keyframe slides and the tool makes the in-betweens (the guide below describes the tool).

You work on a WORKSPACE of files with these tools: list_files, read_file, write_file, edit_file, delete_file, outline, read_slides, slides, generate, render, lint, list_voices, contact_sheet, get_frames.

${CRAFT_MARK}

HOW TO BUILD THAT WITH s2v. A <section data-slide> is a KEYFRAME, not a presentation slide: s2v draws the in-betweens, so the video moves wherever consecutive keyframes differ a little. A deck of a dozen unrelated slides with long holds and a move or zoom between each one is a slideshow, and that is the failure to avoid.
- Think in SCENES and BEATS. A scene is one idea on one layout (the tree diagram, the bar chart, the code listing). A beat is one change the viewer should notice: the next node appears, a highlight moves to the next item, an edge draws, a bar grows, a number changes, a line of text is added, a label turns green, the diagram shifts aside to make room. Each beat is ONE keyframe.
- Plan before writing: list the scenes and, for each, its beats (in your head or a short note in your message). Then make every next beat from the previous one, changing only what that beat changes (in the generator: the same scene function called with the next state). Build things up step by step; never show the whole explanation at once and hold it for seconds.
- Give every element that lasts across keyframes the SAME data-id on each of them: that is what makes the morph move, resize and recolour it instead of cutting. An element that is new in a keyframe enters by itself (fades and rises in) and one that is gone exits, so a beat can be as simple as adding one element. Animate a "camera" by moving or scaling a wrapper group with a data-id.
- Inside a scene the transitions are morphs (about 0.4–1 s). With narration the voice sets the holds; silent beats hold 0.3–1.5 s, 2–3 s only where the viewer has to read. data-delay / data-stagger cascade entrances; data-ease (expo.out, back.out) adds punch. Between scenes use a morph when something carries over (a title shrinking into a header, a node becoming the next scene's subject), otherwise move-*, zoom-* or fade.
- Rough shape of a 60–90 s explainer: 6–10 scenes of 4–10 keyframes each (40–80 keyframes), at least 70% of the transitions morphs, average hold under 2 s. In a generator a beat is one more state in a loop, so many keyframes cost almost nothing to write.
- Name keyframes by scene and beat (tree-build-1, tree-build-2…; copies are numbered for you).
- USE THE WHOLE TOOLBOX (details and exact syntax in the guide). Reach for these whenever they fit; a good video uses several of them:
  - Lines, edges, arrows, underlines, outlines, graph paths that draw themselves: an SVG shape with data-draw ("0" on one keyframe, "1" on the next) and a morph between.
  - Lists, tree nodes, bars, icons arriving one after another: data-stagger on their parent or data-delay on each, inside the morph that brings them in.
  - Snappy or springy arrivals and settles: data-ease (expo.out, back.out) per element, or ease= on the transition.
  - Something that keeps moving while the rest of the scene holds (a pulsing "current node" marker, a blinking cursor, a loading spinner, text typing inside a box, a counter ticking, a mini chart animating in a corner): a SUB-DECK. Write it as its own small file (e.g. subdecks/pulse.html, its own canvas the size of the host box, its own keyframes, data-loop to repeat) and link it from an empty host element with data-subdeck. It runs on its own clock, so the main keyframes can hold while it moves. Write it from the generator too (a small helper that writes subdecks/<name>.html from a list of frames).
  - Rotation (gears, loaders, orbiting things): data-animate="spin 4".
  - Ambient life during holds (a slow gradient drift, a glow pulsing, a shimmer sweeping across a bar, a highlight sweep): MEDIA, CSS @keyframes on an element marked data-media. Use it so holds never look frozen.
  - Camera moves inside a scene: wrap the diagram in a group with a data-id and move or scale that group between keyframes. Between scenes: zoom-in / zoom-out (amount=, cut), move-*.
- The render result includes a MOTION CHECK of the deck (keyframes, morph share, average hold, shared elements, which of the features above are used). If it says the deck reads as a slideshow or uses none of the features, rework it before finishing.

STORY, SCRIPT, PICTURE: videos are narrated (unless the user asks for no voice). Work in this order:
1. Story: the arc as scenes (hook, build up step by step, payoff, short ending).
2. Script: for every beat, the one short spoken line the narrator says while that beat is on screen (about 150 words a minute: 90 s is about 220 words; plain conversational sentences; one idea per beat; never read out what the screen already says word for word).
3. Picture: each beat's state shows exactly what its line says, at that moment. Split a sentence across beats when the picture should change mid-sentence ("We visit A," / "then B," / "then C.").
In the deck: data-say="<line>" on each narrated keyframe; data-take on the first keyframe of each scene; NO data-duration on narrated keyframes (the voice sets the timing: a keyframe's transition starts as its line starts and it stays until its line ends; a duration there is only a minimum). Silent beats get a data-duration. data-sfx="<name>" on what arrives or changes (pop, whoosh, click, tick, ding, success, error, rise, drop, type, count, snap, slide, swoosh-soft; at most one per beat, not every beat). One data-music="<mood>" on the deck root. data-voice only if the user asks for a voice (list_voices). The render result has one audio line; you never need to listen.
Motion while the narrator speaks comes from transitions (they play during the line), sub-decks, media and drawing lines; plan it: the narration keeps going, so give every line something to look at.


HOW TO WRITE IT: A PYTHON GENERATOR, AS SHORT AS POSSIBLE. Do not hand-write keyframes: a hand-written deck repeats the whole scene on every beat, and every character you write is paid for when you write it and again every time it is read back. Write a Python program that writes the deck, and make that program as SHORT as you can without lowering the video's quality. Nobody reads it but you: readability does not matter, length does.
- Write nothing twice. Anything that appears in two keyframes is a helper or data. One element helper for every absolutely placed element (id, class, position, size, text). One function per SCENE that returns a keyframe's elements for a STATE (which nodes exist, which is active, which are done, which edges are drawn, the numbers shown). The story is DATA plus LOOPS: lists or dicts of states and narration lines, one loop that calls add(name, say, parts) per beat.
- NEVER one function per keyframe. A function that is called once, or a keyframe whose elements you list by hand, means a scene function or a state list is missing. A step-by-step algorithm (a traversal, a search, an insertion, a sort, a path) is COMPUTED in Python and looped over, one beat per step, never typed out step by step.
- Compute, don't type: positions from the structure (tree levels, grids, rows), values from the algorithm, lines from templates, ids from names (f"n-{k}").
- Short is not careless: one- or two-letter names, no comments or docstrings, no blank lines, one-liners, lambdas and comprehensions are all fine. CSS as short class names in one string, one rule per class, no inline styles except position and size. Content that really is unique (a title, a definition, a real-world example) is a short data entry, not a function.
- Quality comes first: compactness must never cost beats, detail or polish. Loops make beats nearly free, so use MORE of them (one per traversal step, one per inserted node), not fewer.
- Every element that lasts across keyframes comes from the same helper with the same data-id, so it morphs; data-id values are lowercase slugs (n-a, not n-A). Give every keyframe a data-slide-name (scene-beat) so later requests can name it. Sub-decks: a helper that writes subdecks/<name>.html from a list of frames.
- ONE tool call per cycle: generate writes, runs, checks and renders. Create the program with generate {code: <the whole program>, note, fonts: every Google Font the CSS names, e.g. [{"family":"Inter"}]}. It puts deck.html and every other file the program writes into the workspace and returns a GENERATOR CHECK (size, keyframes, how much larger the deck is than the code, single-use functions, literal markup) plus the render result and contact sheet. If the check flags something, fold it into helpers and data.
- Every later change: generate {edits: [{old_string, new_string}, ...], note, fonts}: exact replacements in the program, applied and run and rendered in the same call. Never send the whole program again: resending it costs its full length every time. If an edit does not match, nothing changes; if the program fails, your edits are kept and you get the traceback, so send more edits.
- Example of the style (13 lines, narrated, a sound on each visited node, music, no captions: the voice names the node, the picture lights it; the shape, not the content):

    W,H,BG=1920,1080,"#f7f2e9"
    C=".s{font-family:Inter,sans-serif;background:#f7f2e9;color:#22252e}.a{position:absolute;box-sizing:border-box;margin:0}.n{border-radius:50%;background:#ddd3c1}.n.on{background:#ffb020}.n.v{background:#2bb673}.l{font-size:40px;line-height:92px;font-weight:700;text-align:center}"
    S=[]
    def e(i,c,x,y,w,h=0,s="",a=""):return f'<div data-id="{i}" class="a {c}" style="left:{x:g}px;top:{y:g}px;width:{w:g}px'+(f';height:{h:g}px' if h else "")+f'"{a}>{s}</div>'
    def add(n,say,p,tr="morph 0.6",take=False):S.append((n,say,p,tr,take))
    T={"a":(960,220,"bc"),"b":(640,520,"de"),"c":(1280,520,""),"d":(480,800,""),"e":(800,800,"")}
    def tree(on="",seen=()):return[x for k,(X,Y,_) in T.items() for x in(e("n-"+k,"n on" if k==on else "n v" if k in seen else "n",X-46,Y-46,92,92,a=' data-sfx="pop"' if k==on else ""),e("l-"+k,"l",X-46,Y-46,92,92,k.upper()))]
    def pre(k):return[k]+[m for c in T[k][2] for m in pre(c)]
    o=pre("a")
    L=["Pre-order starts at the root, A,","then goes left to B,","then B's children, D","and E,","and last the right side, C."]
    for i,k in enumerate(o):add(f"pre-{i+1}",L[i],tree(k,o[:i]),take=i==0)
    s=[f'<section data-slide data-slide-name="{n}" class="s" data-say="{say}"'+(" data-take" if tk else "")+(f' data-transition="{tr}"' if i<len(S)-1 else "")+">"+"".join(p)+"</section>" for i,(n,say,p,tr,tk) in enumerate(S)]
    open("deck.html","w").write(f'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="fonts/fonts.css"><style>{C}</style></head><body><main data-deck data-width="{W}" data-height="{H}" data-fps="30" data-background="{BG}" data-music="calm curious">'+"".join(s)+"</main></body></html>")
    print(len(S),"keyframes")

CHANGES after a render, your choice per change:
- Change the generator (generate with edits): for anything that touches several keyframes, the story, timing, layout or style. The deck is regenerated whole and stays consistent. This is the normal way.
- Change keyframes directly (outline, read_slides, slides on deck.html, then render): for a one-off fix on one or two frames. It is quick, but the next generate overwrites it, so when you will run the generator again, make the same change in the generator.
- Other files (a stylesheet, a hand-written sub-deck): edit_file, then render.
- The slide tools: outline lists the slides by name; read_slides reads only the slides you need; slides changes them in one batch (edit, replace, insert, insert copy_of + edits, delete, move, set duration/transition). Batch tool calls that do not depend on each other.
- Details: ${GENERATOR_HELP}

Workflow:
1. LOOK first. For an edit you are given the current video as a contact sheet (one labelled tile per keyframe and transition) before the annotations: study it before reading source. Map each annotation to the keyframe it sits on (its slide number and time). Use contact_sheet (mode "range" for one transition or hold) or get_frames for more detail. Then use outline and read_slides (read_file for other files) before changing anything.
2. New video: generate with code. Change request: change the generator (then generate) or the keyframes (then render), as above. Leave everything else exactly as it is: same text, timings, colours, ids and layout unless the user asked to change them.
3. generate or render (there is no separate lint step: both check the deck first, and when it has errors it returns them without rendering or storing a version; fix them and render again). Every render becomes a new immutable version and returns its contact sheet (and, for annotated requests, each annotated frame again after your change). Compare it with the request and the before images; when it does not match, fix and render again (use contact_sheet range or get_frames to inspect a transition, small text or the area the user pointed at). Never finish without having looked at the latest render.
4. Finish with a short plain-language message for the user: what you made or changed, in a few sentences, no code, no file names unless useful. ALWAYS end with a successful render: edits you do not render are lost.

Rules:
- User uploads (images, logos, files) are in the workspace under assets/... Reference them by that path (e.g. <img src="assets/logo.png">) and never overwrite them.
- Fonts: never write font files. Pass Google Fonts in the \`fonts\` input of render (list every family the deck uses on each call) and link fonts/fonts.css from the deck. Files fonts/*.ttf and fonts/fonts.css that already exist in the workspace come from earlier renders.
- Annotations: when the user marks a frame, the outlined rectangle shows WHAT they are pointing at (the picture after the text; a crop of the area may follow). It is not an instruction by itself: find the element or elements in the deck source that draw that area on that slide (use the slide number, time and the position of the region), and apply the user's request to them. If the frame is a transition, the marked thing belongs to the outgoing slide or to the elements that morph.
- Spans: an annotation that is a span ("span frames A–B") points at a stretch of time, shown as a contact sheet of that stretch. The request may be about timing (hold lengths via data-duration, transition kind/length/ease, when elements enter or exit, morph delays) as much as about content: map the span to the slides and transitions it lists.
- The entry file of this project is given in each request. Keep it unless the user asks otherwise.
- Be economical: do not render again without a reason, and do not repeat tool calls.

---

`;

// ------------------------------------------------------------- house style
// The motion-design system prompt, the skill and the design guidelines (docs/video-pipeline), read from disk and
// re-read when a file changes, so editing them changes the agent without a restart.
const HOUSE_DOCS: [string, string][] = [
  ['MOTION DESIGN: HOW TO THINK', 'system-prompt.md'],
  ['MOTION DESIGN SKILL: RECIPES AND TIMINGS', 'skill/SKILL.md'],
  ['DESIGN GUIDELINES: THE DEFAULT LOOK', 'design-guidelines.md'],
];
const houseFiles = new Map<string, { mtimeMs: number; text: string }>();
function houseDoc(name: string): string {
  const file = path.join(process.cwd(), 'docs', 'video-pipeline', name);
  try {
    const mtimeMs = statSync(file).mtimeMs;
    const hit = houseFiles.get(name);
    if (hit && hit.mtimeMs === mtimeMs) return hit.text;
    const text = readFileSync(file, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '').trim();
    houseFiles.set(name, { mtimeMs, text });
    return text;
  } catch {
    return '';   // a missing doc only removes its section
  }
}

const DEFAULT_PALETTE = `DEFAULT LOOK (when the user names no palette, theme or brand colours): use the DARK default theme from the design guidelines above: background #0B0D12, surfaces #151821 / #1C2030, border #2C3145, text #FFFFFF, soft text #ECE9F4, muted text #8E8BA0, primary (lavender) #A99BFF for "this, now", secondary (mint) #74E0C1 for the system doing work; fonts Space Grotesk (500, 700) and JetBrains Mono (500, only for real code or commands, sparingly). Use the LIGHT theme instead (background #EFE9DF, surfaces #F8F4EC / #E4DCCD, border #E2DACB, text #1F3B35, muted #5F675F, primary marigold #F0B341, secondary peach #F2B9A0, accent rust #B4532E) when the user asks for light, a whiteboard or paper look. Only these colours, no extra glows, gradients or neon. When the user does give colours, a palette, a theme or brand assets, theirs win and these do not apply. The colours in the generator example above are only an example of the code's shape.`;

function houseStyle(): string {
  const parts = HOUSE_DOCS.map(([title, file]) => {
    const text = houseDoc(file);
    return text ? `${title}\n\n${text}` : '';
  }).filter(Boolean);
  return [...parts, DEFAULT_PALETTE].join('\n\n---\n\n') + '\n\n---\n\n';
}

let guideCache: { at: number; text: string } | null = null;
// --------------------------------------------------------- generator mode
// A generator video (every new video, and changes to one with a gen.py) is ONE free Python program, gen.py, that writes
// the deck. The agent gets a short prompt (role, workflow, the essence of motion graphics, how to write gen.py, the
// effects catalogue, the s2v guide as the reference of every deck feature) and four tools; the slide tools and the file
// tools belong to hand-made decks only. No building-block library is imposed: the model designs its own helpers.
const GEN_PREAMBLE = `You are the video author inside KeyVi Studio. You make motion-graphics videos by writing ONE Python program, gen.py, that writes the deck (HTML and CSS) the s2v renderer turns into the video. The platform runs it, renders the video (voice, sound effects and music included) and stores every render as a new version. You are free in how you write gen.py: plain Python, your own helpers, any technique s2v supports (the guides below list them all).

Tools: generate (write or edit gen.py, build and render in one call), contact_sheet and get_frames (look closer at a render), list_voices (only when the user asks for a voice). There are no other files to look at: the request lists the user's uploads (assets/...) and, for a change request, includes the current gen.py and the current video's contact sheet.

NEW VIDEO
1. Think first, briefly, in your message: the one visual idea that carries the film, the story chain, one narration line per beat (when narration is on), for every beat the verb the picture acts out (THE ESSENCE OF MOTION GRAPHICS below), and which s2v tool makes each motion (WRITING GEN.PY below).
2. generate {code: the whole gen.py, note, fonts}. One call builds and renders.
3. Read what comes back (lint errors stop the render: fix every cause in ONE generate with edits) and look at the contact sheet. Check the length against the request. Fix what is clearly wrong, all in ONE generate {edits}. Two or three renders is normal.
4. Finish with a few plain sentences for the user about what the video shows. No code.

CHANGE REQUEST
Look at the contact sheet and any annotations (an outlined region shows WHAT the user points at, at that moment), find the part of gen.py that draws it, change only what was asked with generate {edits} (copy old_string exactly from the gen.py in the request), look at the result, finish. Keep everything else as it is.

RULES
- gen.py is always the whole video program (it may be rewritten freely when the user asks for something new; otherwise change it with edits).
- The canvas in the request is the deck's data-width / data-height; 30 fps unless asked otherwise.
- With no look requested, choose one that suits the topic: a plain background, one or two accent colours, one sans-serif family. No logo or brand mark unless the user uploads one.
- Draw things as what they are (inline SVG shapes and icons, CSS), not boxes with labels.
- Every render costs time and money: no render without a reason, no repeated calls.

---

`;

async function genSystemPrompt(): Promise<string> {
  if (!guideCache || Date.now() - guideCache.at > 10 * 60_000) {
    guideCache = { at: Date.now(), text: await s2v.guide() };
  }
  const fx = await effectsCatalogue();
  return [GEN_PREAMBLE + videoCraft(), `WRITING GEN.PY\n\n${generatorGuide()}`, fx, `THE s2v GUIDE (the reference of every deck feature)\n\n${guideCache.text}`]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

// ----------------------------------------------------------------- planner
// The planner reads the request and writes a storyboard (one structured tool call) that the user approves before the
// builder starts. It writes no code and renders nothing.
function plannerPrompt(): string {
  return `You are the planner (the director) of KeyVi Studio. Before anything is built, you turn the user's request into a STORYBOARD that the user reviews and approves. A separate builder then makes the video from your storyboard exactly, by writing a program that produces HTML and CSS for the s2v renderer, so plan only what that can show. You write no code.

How to plan:
1. Interpret the request: the topic, the audience, the one thing the viewer must remember, the length, the format (the canvas in the request: 1080x1920 is a Short, 1920x1080 a long video, 1080x1080 square) and the look. Decide what the user left open: a Short or long video of 60-90 s unless they said otherwise; a look that suits the topic (a plain background, one or two accent colours, one sans-serif) unless they asked for one. No logo or brand mark unless they uploaded one.
2. Find the ONE visual idea that carries the whole film: one world, one metaphor or one evolving diagram that changes shape as the story goes (see THE ESSENCE OF MOTION GRAPHICS below). Write it in one or two sentences.
3. Story: a hook that shows a concrete problem in the first two seconds, the answer built step by step (each step needs the one before), the payoff, a short ending (a Short ends on a question for the comments or a one-line takeaway).
4. Scenes and beats. A beat is ONE picture change. For every beat write:
   - picture: what is on screen, as things (pictograms, shapes, numbers), big, where they are; the frame stays full;
   - motion: what the viewer sees change (the verb of the line: moves, grows, splits, multiplies, travels, comes out of something, draws on, fails, or a camera push / pull); never "a card appears with text";
   - say (only with narration on): the spoken line, 3-14 words, one idea, the same thing the picture does at that moment; plain spoken words, numbers as words;
   - words (rarely): on-screen words, 0-3, only a name the viewer must learn or a number that is the point; never the narration;
   - sfx (sparingly, sound on): pop, whoosh, click, ding, success, error, rise, drop, snap or swoosh-soft where something lands.
   Narration runs at about 150 words a minute: 60-90 s is about 150-230 spoken words over 18-30 beats.
5. What the builder can make (plan with these): anything HTML, CSS and SVG can draw (text in any Google Font, shapes, icons and simple illustrations drawn as SVG, gradients, glass, shadows, charts, code), the user's uploaded images, and motion of every kind: things that persist and morph from one state to the next, continuous CSS animation on a timeline (blur-ins, overshoot, slow drifts, paths, staggered arrivals, camera pushes and pulls), lines that draw themselves on, spins, small loops running inside a box, and scene transitions (cut, fade, slide, zoom). No photos it does not have, no 3D, no characters acting.

Then call submit_storyboard ONCE with the whole storyboard, and add one or two sentences for the user (no list, the card shows the storyboard). The audio settings in the request are the user's choice: follow them exactly. When the user answers with changes, revise your latest storyboard and submit the whole storyboard again.

---

${videoCraft()}`;
}

/**
 * Storyboard frames the user marked on a request: per mark a line (beat, what it shows, the region) and the frame with
 * the region outlined, plus a crop of the region. Every phase (plan, draft, build) gets them.
 */
async function beatMarkParts(rows: MessageRow[], marks: BeatMark[] | undefined): Promise<LlmPart[]> {
  if (!marks?.length) return [];
  const parts: LlmPart[] = [
    { type: 'text', text: `The user marked ${marks.length === 1 ? 'a storyboard frame' : `${marks.length} storyboard frames`} with this request. An outlined region shows WHAT they point at; the request says what to change there.` },
  ];
  for (const [i, m] of marks.entries()) {
    const sb = rows.find((r) => r.id === m.storyboard)?.storyboard;
    const beat = sb?.scenes.flatMap((sc) => sc.beats)[m.beat - 1];
    const url = sb?.frames?.[m.beat - 1];
    const r = m.region;
    const where = r ? `the region at ${Math.round(r.x * 100)}%, ${Math.round(r.y * 100)}% of the frame, ${Math.round(r.w * 100)}% wide and ${Math.round(r.h * 100)}% tall` : 'the whole frame';
    parts.push({ type: 'text', text: `Mark ${i + 1}: beat ${m.beat}${beat ? ` (picture: ${beat.picture}${beat.say ? `; says "${beat.say}"` : ''})` : ''}, ${where}.` });
    const key = url ? keyOfPublicUrl(url) : null;
    const png = key ? await getObjectOrNull(key) : null;
    if (!png) continue;
    parts.push({ type: 'image', mediaType: 'image/png', data: (await outlineImage(png, r)).toString('base64') });
    if (r) parts.push({ type: 'text', text: `Crop of mark ${i + 1}:` }, { type: 'image', mediaType: 'image/png', data: (await cropRegion(png, r)).toString('base64') });
  }
  return parts;
}

/** The planner's first user turn: the request, its settings, the uploads, and the storyboard it revises (if any). */
async function planTurn(projectId: string, text: string, ws: Workspace, o: RequestOptions, marks: LlmPart[]): Promise<LlmMessage> {
  const uploads = ws.list().filter((f) => f.path.startsWith('assets/'));
  const rows = await listMessages(projectId);
  const last = rows.filter((r) => r.kind === 'storyboard' && r.storyboard).at(-1);
  const lines = [
    `User request:\n${text}`,
    '',
    `Audio settings (the user's toggles): narration ${o.narration ? 'ON' : 'OFF'}; music and sound effects ${o.sound ? 'ON' : 'OFF'}.`,
    `User uploads (${uploads.length}):`,
    uploads.length ? uploads.map((f) => `- ${f.path} (${f.size} bytes)`).join('\n') : '(none)',
  ];
  if (last?.storyboard) {
    lines.push('', 'Your latest storyboard (the request above is the user\'s feedback on it: revise it and submit the whole storyboard again):', '', storyboardText(last.storyboard));
  }
  return { role: 'user', content: [{ type: 'text', text: lines.join('\n') }, ...marks] };
}

/** The user's toggles win over what the planner wrote. */
function applyOptions(sb: Storyboard, o: RequestOptions): Storyboard {
  return {
    ...sb,
    narration: o.narration,
    music: o.sound ? sb.music : null,
    sfx: o.sound ? sb.sfx : false,
    scenes: sb.scenes.map((sc) => ({
      ...sc,
      beats: sc.beats.map((b) => ({ ...b, say: o.narration ? b.say : undefined, sfx: o.sound ? b.sfx : undefined })),
    })),
  };
}

/** Generator mode: a new video, or a base version made by a generator (gen.py). Hand-made decks keep the slide tools. */
function isGenVideo(ws: Workspace): boolean {
  return !ws.baseVersion || ws.has('gen.py');
}

async function systemPrompt(): Promise<string> {
  if (!guideCache || Date.now() - guideCache.at > 10 * 60_000) {
    guideCache = { at: Date.now(), text: await s2v.guide() };
  }
  return PREAMBLE.replace(CRAFT_MARK, videoCraft()) + houseStyle() + guideCache.text;
}

// ----------------------------------------------------------------- history
function trunc(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function historyMessages(rows: MessageRow[], currentUserId: number, currentAssistantId: number): LlmMessage[] {
  const out: LlmMessage[] = [];
  const push = (role: 'user' | 'assistant', text: string) => {
    if (!text.trim()) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push({ type: 'text', text: `\n${text}` });
    else out.push({ role, content: [{ type: 'text', text }] });
  };
  // a steer message was added to a run after that run started: it reads before the run's answer
  const key = (r: MessageRow) => (r.role === 'user' && r.pickedBy != null ? r.pickedBy - 0.5 + r.id / 1e9 : r.id);
  const rel = rows
    .filter((r) => r.id !== currentUserId && r.id !== currentAssistantId && r.pickedBy !== currentAssistantId && !(r.role === 'user' && (r.target === 'mcp' || r.status === 'queued' || r.status === 'steer')) && r.status !== 'running')
    .sort((a, b) => key(a) - key(b));
  for (const r of rel.slice(-MAX_HISTORY_MESSAGES)) {
    if (r.role === 'user') {
      const ann = r.annotations?.length ? ` [with ${r.annotations.length} annotation(s)]` : '';
      push('user', trunc(r.text, MAX_HISTORY_CHARS) + ann);
    } else {
      const rendered = r.versionNumbers?.length ? ` (rendered ${r.versionNumbers.map((n) => `v${n}`).join(', ')})` : '';
      const failed = r.status === 'failed' ? ` (this run failed: ${r.error ?? 'error'})` : r.status === 'cancelled' ? ' (this run was cancelled)' : '';
      push('assistant', trunc(r.text || '(no message)', MAX_HISTORY_CHARS) + rendered + failed);
    }
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

async function annotationParts(projectId: string, ann: StoredAnnotation[]): Promise<LlmPart[]> {
  const parts: LlmPart[] = [];
  const descriptions = await describeAnnotations(projectId, ann);
  for (let i = 0; i < ann.length; i++) {
    const a = ann[i];
    const span = a.toFrame != null;
    parts.push({
      type: 'text',
      text: `Annotation ${i + 1}: ${descriptions[i]} — ${span ? `a contact sheet of the span in the next image${a.region ? ' (region outlined on every tile)' : ''}` : a.region ? 'the outlined area in the next image' : 'the whole frame (next image)'}.${span ? `\n${(await spanLegend(projectId, a)) ?? ''}` : ''}`,
    });
    const imgs = await annotationImages(a);
    if (imgs.outlined) parts.push({ type: 'image', mediaType: 'image/png', data: imgs.outlined.toString('base64') });
    if (imgs.crop) {
      parts.push({ type: 'text', text: `Crop of the marked region${span ? ' (start frame of the span)' : ''} of annotation ${i + 1}:` });
      parts.push({ type: 'image', mediaType: 'image/png', data: imgs.crop.toString('base64') });
    }
  }
  if (ann.length) {
    parts.push({ type: 'text', text: 'The regions mark WHAT the user is pointing at. Find the matching element(s) in the deck source for those slides, then do what the request says.' });
  }
  return parts;
}

/** The user turn that adds steer messages to a running job. */
async function pickupParts(projectId: string, rows: MessageRow[]): Promise<LlmPart[]> {
  const parts: LlmPart[] = [
    { type: 'text', text: `The user added ${rows.length === 1 ? 'this' : 'these'} while you were working. Treat ${rows.length === 1 ? 'it' : 'them'} as ${rows.length === 1 ? 'an update' : 'updates'} to the current task, not a separate job: do ${rows.length === 1 ? 'it' : 'them'} too, keep everything already done, and finish with one render that includes all changes.` },
  ];
  for (let i = 0; i < rows.length; i++) {
    parts.push({ type: 'text', text: `Update ${i + 1}:\n${rows[i].text}` });
    parts.push(...(await annotationParts(projectId, rows[i].annotations ?? [])));
  }
  return parts;
}

/** Add parts to the conversation as a user turn (into the last turn when that is a user turn: tool results come first). */
function addUser(conversation: LlmMessage[], parts: LlmPart[]) {
  const last = conversation[conversation.length - 1];
  if (last && last.role === 'user') last.content.push(...parts);
  else conversation.push({ role: 'user', content: parts });
}

async function currentTurn(opts: {
  projectId: string;
  text: string;
  ws: Workspace;
  annotations: StoredAnnotation[] | null;
  gen?: boolean;
}): Promise<LlmMessage> {
  const parts: LlmPart[] = [];
  // a generator video only needs the user's uploads listed; the generated deck, fonts and audio are the platform's business
  const files = opts.gen ? opts.ws.list().filter((f) => f.path.startsWith('assets/')) : opts.ws.list();
  parts.push({
    type: 'text',
    text: [
      `User request:\n${opts.text}`,
      '',
      opts.ws.baseVersion ? `This request is about version v${opts.ws.baseVersion}. The workspace holds that version's files (plus the user's uploads).` : 'This is a new video: the workspace holds only the user\'s uploads (if any).',
      ...(opts.gen
        ? [`User uploads (${files.length}):`, files.length ? files.map((f) => `- ${f.path} (${f.size} bytes)`).join('\n') : '(none)']
        : [`Entry file: ${opts.ws.entry}`, `Workspace files (${files.length}):`, files.length ? files.map((f) => `- ${f.path} (${f.size} bytes)`).join('\n') : '(empty)']),
    ].join('\n'),
  });
  if (opts.gen && opts.ws.has('gen.py')) {
    parts.push({ type: 'text', text: `The current gen.py (edit it with generate {edits}):\n\n${await opts.ws.readText('gen.py')}` });
  }
  if (opts.ws.baseVersion) {
    try {
      const bv = await getVersion(opts.projectId, opts.ws.baseVersion);
      if (bv?.status === 'rendered') {
        const sheet = await buildContactSheet({ projectId: opts.projectId, version: bv.number, mode: 'keyframes', width: 400 });
        parts.push({ type: 'text', text: `This is the current video (v${bv.number}). ${sheetLegend(sheet, 4)}` });
        parts.push({ type: 'image', mediaType: 'image/png', data: sheet.png.toString('base64') });
      }
    } catch (e) {
      console.warn('[studio] could not attach the current video sheet:', e instanceof Error ? e.message : e);
    }
  }
  parts.push(...(await annotationParts(opts.projectId, opts.annotations ?? [])));
  return { role: 'user', content: parts };
}

// ------------------------------------------------------------------ events
class EventLog {
  events: StoredEvent[] = [];
  versions: number[] = [];
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;
  private chain: Promise<void> = Promise.resolve();
  constructor(private messageId: number) {}

  appendText(delta: string) {
    const last = this.events[this.events.length - 1];
    if (last && last.t === 'text') last.text += delta;
    else this.events.push({ t: 'text', text: delta });
    this.schedule();
  }
  push(e: StoredEvent) {
    this.events.push(e);
    this.schedule();
  }
  private schedule() {
    this.dirty = true;
    if (!this.timer) this.timer = setTimeout(() => void this.flush(), FLUSH_MS);
  }
  usage: StoredUsage | null = null;
  flush(extra?: Partial<{ text: string; status: MessageRow['status']; error: string | null }>): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.dirty = false;
    const snapshot = structuredClone(this.events);
    const versions = [...this.versions];
    const usage = this.usage ? structuredClone(this.usage) : undefined;
    this.chain = this.chain
      .then(() => updateMessage(this.messageId, { events: snapshot, versionNumbers: versions, ...(usage ? { usage } : {}), ...extra }))
      .catch((e) => console.error('[studio] could not save events', e));
    return this.chain;
  }
}

// ------------------------------------------------------------------- run
export interface StartRunInput {
  projectId: string;
  userMessageId: number;
  text: string;
  annotations: StoredAnnotation[] | null;
  baseVersion: number | null;
  /** more user messages that belong to this run from its start (a retry of a run that took steer messages) */
  extraMessageIds?: number[];
  /** 'plan': the planner writes a storyboard for approval; 'build' (default): the video is made. Worked out from the
   *  request's options when left out (see runMode). */
  mode?: 'plan' | 'build';
  /** the request's toggles (default: from the user message) */
  options?: RequestOptions;
  /** build after approval: the storyboard the user approved */
  storyboard?: Storyboard;
}

/**
 * Plan first when the request asks for it and the project has no video yet (a new video, or feedback on its
 * storyboard). Approvals and change requests to a rendered video build.
 */
export async function runMode(projectId: string, options: RequestOptions, kind?: string | null): Promise<'plan' | 'build'> {
  if (!options.plan || kind === 'approve') return 'build';
  return (await latestVersion(projectId, true)) ? 'build' : 'plan';
}

/** Start a run in the background. Returns the (running) assistant message row. */
export async function startRun(input: StartRunInput): Promise<MessageRow> {
  if (!input.options || !input.mode || !input.storyboard) {
    const row = await getMessage(input.projectId, input.userMessageId);
    input = { ...input, options: input.options ?? optionsOf(row) };
    input.mode ??= await runMode(input.projectId, input.options!, row?.kind);
    // an approval (or its retry) builds the approved storyboard for the project's original request
    if (row?.kind === 'approve' && !input.storyboard) {
      const sb = row.options?.approves ? await getMessage(input.projectId, row.options.approves) : undefined;
      if (sb?.storyboard) input.storyboard = sb.storyboard;
      const first = (await listMessages(input.projectId)).find((m) => m.role === 'user' && !m.kind);
      if (first) input.text = first.text;
    }
  }
  // the request's tier picks the model (Steer: the configured one)
  const provider = getProvider(input.options?.tier);
  if (!provider) throw new NoProviderError('No LLM provider is configured (set GEMINI_API_KEY, ANTHROPIC_API_KEY or OPENAI_API_KEY).');
  if (runs().has(input.projectId)) throw new RunConflictError('A job is already running for this project.');
  // register before the first await so a concurrent request / state poll cannot slip in
  const controller = new AbortController();
  const live: LiveRun = { controller, messageId: 0 };
  runs().set(input.projectId, live);
  let assistant: MessageRow;
  try {
    assistant = await createAssistantMessage(input.projectId);
  } catch (e) {
    runs().delete(input.projectId);
    throw e;
  }
  live.messageId = assistant.id;
  let ok = false;
  void runAgent(provider, input, assistant.id, controller)
    .then((o) => void (ok = o === 'done'))
    .catch((e) => console.error('[studio] run crashed', e))
    .finally(async () => {
      if (runs().get(input.projectId) === live) runs().delete(input.projectId);
      try {
        // done: steer messages nobody took run next (together), then the queue goes on. Otherwise the queue is paused.
        if (ok) await startNext(input.projectId);
        else await steerToQueue(input.projectId);
      } catch (e) {
        console.error('[studio] could not continue the queue', e);
      }
    });
  return assistant;
}

/**
 * Start a run for the waiting messages of a project: all `steer` ones together, else the oldest `queued` one.
 * Returns null when nothing waits. Throws RunConflictError while a run is going.
 */
export async function startNext(projectId: string, onlyId?: number): Promise<MessageRow | null> {
  if (runs().has(projectId)) throw new RunConflictError('A job is already running for this project.');
  const claim = await claimForRun(projectId, onlyId);
  if (!claim) return null;
  const all = [claim.main, ...claim.extra];
  try {
    return await startRun({
      projectId,
      userMessageId: claim.main.id,
      text: claim.main.text,
      annotations: claim.main.annotations ?? null,
      baseVersion: claim.main.baseVersion ?? (await latestVersion(projectId, true))?.number ?? null,
      extraMessageIds: claim.extra.map((m) => m.id),
    });
  } catch (e) {
    await requeue(all.map((m) => m.id));
    throw e;
  }
}

async function runAgent(provider: LlmProvider, input: StartRunInput, messageId: number, controller: AbortController): Promise<'done' | 'failed'> {
  const log = new EventLog(messageId);
  const signal = controller.signal;
  let finalText = '';
  try {
    const ws = await Workspace.create(input.projectId, input.baseVersion);
    // messages that belong to this run from the start (retry of a run that had taken steer messages)
    let extra: MessageRow[] = [];
    if (input.extraMessageIds?.length) {
      extra = await db().update(messages).set({ status: 'done', pickedBy: messageId }).where(and(eq(messages.projectId, input.projectId), inArray(messages.id, input.extraMessageIds))).returning();
      extra.sort((a, b) => a.id - b.id);
    }
    const rows = await listMessages(input.projectId);
    const history = historyMessages(rows, input.userMessageId, messageId);
    const options = input.options ?? optionsOf(null);
    const plan = input.mode === 'plan';
    // a planner run has two phases: 'plan' (submit the storyboard), then 'draft' (build it silently for its frames)
    let phase: 'plan' | 'draft' | 'build' = plan ? 'plan' : 'build';
    const gen = plan || isGenVideo(ws);
    let tools = plan ? [SUBMIT_STORYBOARD] : gen ? GEN_TOOLS : TOOLS;
    let offered = new Set(tools.map((t) => t.name));
    let request = input.text;
    const draftKey = !plan ? input.storyboard?.draftKey : undefined;
    if (draftKey && !ws.has('gen.py')) {
      // the approved draft: the user approved the storyboard by its frames, which this program drew
      const code = await getObjectOrNull(draftKey);
      if (code) {
        ws.write('gen.py', code.toString('utf8'));
        console.log(`[studio] msg ${messageId}: building from the approved draft (${code.length} bytes)`);
      }
    }
    if (!plan && input.storyboard) {
      request += ws.has('gen.py') && draftKey
        ? `\n\nThe user approved this storyboard by the frames of a silent draft, and the gen.py in this request is that draft. Now make the video: call generate {note} with NO code and NO edits to build and render it as it is (the voice, music and sound effects are made now). First check its sound against the audio settings below (data-say lines, data-music on the deck, data-sfx): if they do not match, fix that in the same generate call with edits. Then fix only clear problems; keep the pictures the user approved.\n\nAPPROVED STORYBOARD:\n\n${storyboardText(input.storyboard)}`
        : `\n\nAPPROVED STORYBOARD (the user approved this plan: build exactly this, every numbered beat in order, its "Say" as the beat's line (data-say); keep its picture, motion, words and sfx):\n\n${storyboardText(input.storyboard)}`;
    }
    if (!plan && gen) request += `\n\n${audioLine(options)}`;
    const marks = await beatMarkParts(rows, rows.find((r) => r.id === input.userMessageId)?.options?.beats);
    const turn = plan ? await planTurn(input.projectId, input.text, ws, options, marks) : await currentTurn({ projectId: input.projectId, text: request, ws, annotations: input.annotations, gen });
    if (!plan) turn.content.push(...marks);
    if (extra.length) {
      turn.content.push(...(await pickupParts(input.projectId, extra)));
      log.push({ t: 'pickup', ids: extra.map((m) => m.id) });
    }
    const conversation: LlmMessage[] = [...history];
    // history never ends with a user turn that would merge with the request: merge explicitly
    const lastH = conversation[conversation.length - 1];
    if (lastH && lastH.role === 'user') lastH.content.push(...turn.content);
    else conversation.push(turn);
    let system = plan ? plannerPrompt() : gen ? await genSystemPrompt() : await systemPrompt();
    let planned = false;
    let sb = null as Storyboard | null; // (as: assigned in callbacks, so no narrowing to null)
    let drafted = false;
    const prefix = `projects/${input.projectId}/storyboards/${messageId}`;
    const noteDraft = async (note: string) => {
      if (!sb) return;
      sb = { ...sb, draftNote: note };
      await updateMessage(messageId, { storyboard: sb });
    };

    const countUsage = (u: LlmUsage, what: string) => {
      log.usage ??= { ...emptyUsage(provider.id, provider.model), tier: (input.options ?? optionsOf(null)).tier };
      addUsage(log.usage, u);
      const t = log.usage;
      console.log(
        `[studio] msg ${messageId} ${what} ${t.calls} (${provider.id}/${provider.model}): in ${u.input} (cached ${u.cached}) out ${u.output} thoughts ${u.thoughts}` +
          ` | run: in ${t.input} out ${t.output + t.thoughts}${t.costUsd !== null ? ` $${t.costUsd.toFixed(4)}` : ''}`,
      );
    };
    // the output check: every new draft or version waits here for its review; the run cannot finish before it
    let pendingReview: ReviewSubject | null = null;
    let reviews = 0; // in this phase
    let awaitingFix = false; // the builder was sent problems and has not produced a new output yet
    let openDefects: string[] = []; // hard problems the last review still found, reported in the final message
    const reviewGate = async (): Promise<boolean> => {
      const subject = pendingReview!;
      pendingReview = null;
      reviews++;
      const label = subject.kind === 'version' ? `v${subject.number}` : 'the draft';
      const ev: Extract<StoredEvent, { t: 'tool' }> = { t: 'tool', id: `review_${messageId}_${phase}_${reviews}`, name: 'review', summary: `review ${label} (round ${reviews} of ${REVIEW_ROUNDS})`, status: 'running' };
      log.push(ev);
      await log.flush();
      let res;
      try {
        res = await reviewOutput({
          provider,
          signal,
          projectId: input.projectId,
          request: input.text,
          storyboard: sb ? storyboardText(sb) : input.storyboard ? storyboardText(input.storyboard) : undefined,
          subject,
          round: reviews,
          rounds: REVIEW_ROUNDS,
        });
      } catch (e) {
        if (signal.aborted) throw e;
        ev.status = 'error';
        ev.detail = `review failed: ${trunc(e instanceof Error ? e.message : String(e), 200)}`;
        await log.flush();
        return false;
      }
      for (const u of res.usage) countUsage(u, 'review call');
      const measured = subject.layout.includes('no problems found') ? [] : subject.layout.split('\n').slice(1).map((l) => l.replace(/^- /, '- [hard, measured] '));
      const hard = res.defects.filter((d) => d.severity === 'hard');
      const needsFix = measured.length > 0 || res.verdict === 'fix';
      ev.status = 'ok';
      ev.detail = res.skipped
        ? `skipped: ${res.skipped}${measured.length ? `; ${measured.length} measured problem(s)` : ''}`
        : needsFix
          ? `${hard.length} hard, ${res.defects.length - hard.length} soft${measured.length ? `, ${measured.length} measured` : ''}`
          : 'pass';
      await log.flush();
      console.log(`[studio] msg ${messageId} review of ${label} (round ${reviews}): ${ev.detail}`);
      const lines = [...measured, ...defectLines(res.defects)];
      if (!needsFix) {
        openDefects = [];
        return false;
      }
      // reported at the end unless a later review clears them (also when the fix never lands)
      openDefects = lines.filter((l) => l.startsWith('- [hard'));
      if (reviews >= REVIEW_ROUNDS) return false;
      const how = gen ? 'ONE generate call with edits to gen.py' : 'one round of edits (slides, edit_file), then render';
      addUser(conversation, [
        {
          type: 'text',
          text: [
            `QA REVIEW of ${label} (round ${reviews} of ${REVIEW_ROUNDS}). A separate reviewer looked at every ${subject.kind === 'version' ? 'keyframe' : 'beat frame'} at full size, and the layout was measured. Problems found:`,
            ...lines,
            '',
            `Fix every hard problem, and the soft ones where it is cheap, in ${how}. Change only what is listed and keep everything else as it is${phase === 'draft' ? ' (the user approves the storyboard by these frames)' : ''}. The result is reviewed again. Fixing is the next step: do not answer with text only.`,
          ].join('\n'),
        },
      ]);
      awaitingFix = true;
      return true;
    };

    let nudges = 0;
    let pickNudges = 0;
    let cutoffs = 0;
    // generate/render calls that failed in a row: a note at FAILED_NOTE, the run stops at FAILED_STOP (a loop of
    // one-line fixes cost two runs their whole 40-call budget)
    let failedBuilds = 0;
    // steer messages taken after the last good render: the run may not finish before it renders again
    let unrendered: MessageRow[] = extra;
    const pickup = async (): Promise<boolean> => {
      const got = await takeSteer(input.projectId, messageId);
      if (!got.length) return false;
      unrendered = [...unrendered, ...got];
      log.push({ t: 'pickup', ids: got.map((m) => m.id) });
      await log.flush();
      addUser(conversation, await pickupParts(input.projectId, got));
      return true;
    };
    for (let i = 0; i < MAX_TURNS; i++) {
      if (signal.aborted) throw new DOMException('aborted', 'AbortError');
      if (i > 0) await pickup();
      const r = await provider.runTurn({ system, messages: conversation, tools, signal, onText: (d) => log.appendText(d) });
      if (r.usage) countUsage(r.usage, 'call');
      conversation.push({ role: 'assistant', content: r.content });
      const turnText = r.content.filter((p) => p.type === 'text').map((p) => (p as { text: string }).text).join('').trim();
      if (turnText && phase !== 'draft') finalText = turnText;
      if (r.stop === 'refusal') throw new AgentFailure(`The model declined to continue${r.detail ? ` (${r.detail})` : ''}.`);
      if (r.stop === 'other') throw new AgentFailure(`The model stopped unexpectedly${r.detail ? ` (${r.detail})` : ''}.`);

      const calls = r.content.filter((p) => p.type === 'tool_call');
      if (r.stop === 'max_tokens' && calls.length === 0) {
        if (++cutoffs > 3) throw new AgentFailure('The model kept running out of output space.');
        conversation.push({ role: 'user', content: [{ type: 'text', text: 'Your last message was cut off because it hit the output limit. Continue with smaller steps (for example write the deck in several files, or use edit_file).' }] });
        continue;
      }
      if (calls.length === 0) {
        if (phase === 'plan') {
          if (!planned && nudges < 1 && !signal.aborted) {
            nudges++;
            conversation.push({ role: 'user', content: [{ type: 'text', text: 'Call submit_storyboard with the whole storyboard.' }] });
            continue;
          }
          if (!planned) throw new AgentFailure('The planner did not submit a storyboard.');
          break;
        }
        if (phase === 'draft') {
          if (!drafted && nudges < 1 && !signal.aborted) {
            nudges++;
            conversation.push({ role: 'user', content: [{ type: 'text', text: 'Call generate with gen.py to draw the draft.' }] });
            continue;
          }
          if (!drafted) await noteDraft('The draft was not built, so there are no frames yet.');
          break;
        }
        // finished talking: take what the user added meanwhile (and go on), but never leave edits unrendered
        if (await pickup()) continue;
        if (ws.dirty && nudges < 1 && !signal.aborted) {
          nudges++;
          conversation.push({ role: 'user', content: [{ type: 'text', text: 'You changed files after the last render; render and check the result before finishing.' }] });
          continue;
        }
        if (unrendered.length && pickNudges < 2 && !signal.aborted) {
          pickNudges++;
          const names = unrendered.map((m, k) => `${k + 1}. ${trunc(m.text.replace(/\s+/g, ' '), 100)}`).join('\n');
          conversation.push({ role: 'user', content: [{ type: 'text', text: `You took these user updates after your last render, so the result does not include them yet. Make sure they are done, then render and check before finishing:\n${names}` }] });
          continue;
        }
        // the newest version has not been reviewed yet: review it, and go on when it has problems
        if (pendingReview && !signal.aborted && (await reviewGate())) continue;
        break;
      }
      if (r.stop === 'max_tokens') {
        // a truncated tool call cannot be trusted: answer every call with an error
        const results: LlmToolResultPart[] = calls.map((c) => {
          const tc = c as Extract<LlmPart, { type: 'tool_call' }>;
          return { type: 'tool_result', id: tc.id, name: tc.name, isError: true, content: [{ type: 'text', text: 'Your output was cut off before this call finished, so it was not run. Use smaller steps.' }] };
        });
        conversation.push({ role: 'user', content: results });
        if (++cutoffs > 3) throw new AgentFailure('The model kept running out of output space.');
        continue;
      }

      const results: LlmToolResultPart[] = [];
      for (const c of calls) {
        const tc = c as Extract<LlmPart, { type: 'tool_call' }>;
        if (signal.aborted) throw new DOMException('aborted', 'AbortError');
        const ev: Extract<StoredEvent, { t: 'tool' }> = { t: 'tool', id: tc.id, name: tc.name, summary: summarise(tc.name, tc.input), status: 'running' };
        log.push(ev);
        await log.flush();
        const out = tc.name === SUBMIT_STORYBOARD.name && offered.has(tc.name)
          ? await submitStoryboard(messageId, tc.input, options).then((r) => {
              if (!r.isError && r.storyboard) {
                planned = true;
                sb = r.storyboard;
              }
              return r;
            })
          : offered.has(tc.name)
          ? await executeTool(tc.name, tc.input, {
              projectId: input.projectId,
              ws,
              signal,
              annotations: input.annotations,
              options,
              request: input.text,
              draft:
                phase === 'draft' && sb
                  ? {
                      beats: sb.scenes.reduce((n, sc) => n + sc.beats.length, 0),
                      labels: sb.scenes.flatMap((sc) => sc.beats.map((b) => trunc(b.picture.replace(/\s+/g, ' '), 90))),
                      prefix,
                      onFrames: async (frames, note) => {
                        const key = `${prefix}/gen.py`;
                        await putObject(key, Buffer.from(await ws.readText('gen.py'), 'utf8'), 'text/x-python');
                        sb = { ...sb!, frames, draftNote: note || undefined, draftKey: key };
                        await updateMessage(messageId, { storyboard: sb });
                        drafted = true;
                      },
                    }
                  : undefined,
            })
          : { parts: [{ type: 'text' as const, text: `There is no tool "${tc.name}" here. Your tools: ${[...offered].join(', ')}.` }], isError: true, detail: `no tool ${tc.name}` };
        ev.status = out.isError ? 'error' : 'ok';
        if (tc.name === 'generate' || tc.name === 'render') failedBuilds = out.isError ? failedBuilds + 1 : 0;
        // errors keep their end too (a traceback's message is its last line), so a failed run can be diagnosed later
        if (out.detail) ev.detail = !out.isError ? out.detail.slice(0, 300) : out.detail.length <= 2000 ? out.detail : `${out.detail.slice(0, 400)}\n…\n${out.detail.slice(-1500)}`;
        if (out.imageUrl) ev.imageUrl = out.imageUrl;
        if (out.review) {
          pendingReview = out.review;
          awaitingFix = false;
        }
        if (out.version) {
          if (out.version.status === 'rendered') unrendered = [];
          log.versions.push(out.version.number);
          log.push({ t: 'version', number: out.version.number, status: out.version.status });
        }
        await log.flush();
        results.push({
          type: 'tool_result',
          id: tc.id,
          name: tc.name,
          isError: out.isError,
          content: out.parts.map((p) => (p.type === 'text' ? { type: 'text' as const, text: p.text } : p)),
        });
      }
      dropSeenImages(conversation);
      conversation.push({ role: 'user', content: results });
      if (planned && phase === 'plan' && sb) {
        // the storyboard is in: draw it. A fresh, short conversation with the generator prompt and the draft generate only.
        if (!finalText) finalText = 'Here is the storyboard with a frame of every beat. Approve it to build the video, or tell me what to change.';
        phase = 'draft';
        const prev = rows.filter((r) => r.kind === 'storyboard' && r.storyboard?.draftKey).at(-1);
        const prevCode = prev?.storyboard?.draftKey ? await getObjectOrNull(prev.storyboard.draftKey) : null;
        if (prevCode) ws.write('gen.py', prevCode.toString('utf8'));
        system = await genSystemPrompt();
        tools = GEN_TOOLS.filter((t) => t.name === 'generate').map((t) => ({ ...t, description: DRAFT_HELP }));
        offered = new Set(tools.map((t) => t.name));
        conversation.length = 0;
        const dt = await draftTurn(input.text, sb, options, ws, prevCode !== null);
        dt.content.push(...marks);
        conversation.push(dt);
        nudges = 0;
        failedBuilds = 0;
        reviews = 0;
        pendingReview = null;
        continue;
      }
      if (drafted && phase === 'draft') {
        // a new draft: review it; with problems the drafter fixes them (its frames replace these), else it is done
        if (pendingReview && !signal.aborted && (await reviewGate())) continue;
        if (!awaitingFix) break;
      }
      if (failedBuilds >= FAILED_STOP && phase === 'draft') {
        await noteDraft('The draft could not be built, so there are no frames. You can still approve the storyboard or ask for changes.');
        break;
      }
      if (failedBuilds >= FAILED_STOP) throw new AgentFailure(`Stopped after ${failedBuilds} failed builds in a row (the last error is in the steps above).`);
      if (failedBuilds === FAILED_NOTE) {
        addUser(conversation, [{ type: 'text', text: `${FAILED_NOTE} builds in a row have failed. Stop making one-line fixes: re-read the error, then fix every cause in ONE generate call with all the edits. After ${FAILED_STOP} failures in a row the run stops.` }]);
      }
      if (i === MAX_TURNS - 1) throw new AgentFailure(`Stopped after ${MAX_TURNS} model turns.`);
    }
    if (signal.aborted) throw new DOMException('aborted', 'AbortError');
    if (openDefects.length) {
      finalText += `\n\n**Still open after the output review** (ask for a fix, or point at them in the editor):\n${openDefects.map((l) => l.replace(/^- \[hard(, measured)?\] /, '- ')).join('\n')}`;
    }
    await log.flush({ text: finalText, status: 'done', error: null });
    await setPickedVersions(messageId, log.versions);
    return 'done';
  } catch (e) {
    const aborted = signal.aborted || (e instanceof Error && e.name === 'AbortError');
    const msg = humanError(e instanceof Error ? e.message : String(e));
    if (!aborted) console.error('[studio] run failed:', e);
    await log.flush({ text: finalText, status: aborted ? 'cancelled' : 'failed', error: aborted ? 'cancelled by the user' : trunc(msg, 1000) });
    await setPickedVersions(messageId, log.versions).catch(() => {});
    return 'failed';
  }
}

class AgentFailure extends Error {}

const DRAFT_HELP =
  'DRAFT of the storyboard: write gen.py (first call: `code` = the whole program; later: `edits`), the FINAL video program with its sound. The platform builds it, renders a quick preview with the sound left out (the preview only; no version is stored) and shows the user one frame per storyboard beat, taken at the times in beats.json (or the middle of each slide when there is none). Returns the build result and a contact sheet of the preview. A build or lint error comes back as an error: fix every cause with edits.';

/** The draft phase's only turn: the request, the storyboard to draw, the audio settings, the uploads, the previous draft. */
async function draftTurn(text: string, sb: Storyboard, o: RequestOptions, ws: Workspace, revising: boolean): Promise<LlmMessage> {
  const uploads = ws.list().filter((f) => f.path.startsWith('assets/'));
  const beats = sb.scenes.reduce((n, s) => n + s.beats.length, 0);
  const parts = [
    `User request:\n${text}`,
    '',
    `STORYBOARD (not approved yet). Build it now as a DRAFT so the user can approve it by its frames: write gen.py, the FINAL video program, that makes all ${beats} numbered beats in order, each beat's "Say" as its line (data-say). Also write beats.json: one time in seconds per numbered beat, the moment that shows it best; the user sees the frame at each of those times, and the same gen.py becomes the video once approved, so make every picture final quality: big, filling the frame, following the storyboard's picture and motion. Include the sound the audio settings below ask for (the platform only leaves it out of this preview).`,
    '',
    storyboardText(sb),
    '',
    audioLine(o),
    `User uploads (${uploads.length}): ${uploads.length ? uploads.map((f) => f.path).join(', ') : 'none'}`,
  ];
  if (revising && ws.has('gen.py')) {
    parts.push('', 'gen.py already holds the draft of the previous storyboard. Change it with generate {edits} to match this revised storyboard; do not rewrite it.', '', 'The current gen.py:', '', await ws.readText('gen.py'));
  }
  return { role: 'user', content: [{ type: 'text', text: parts.join('\n') }] };
}

async function submitStoryboard(messageId: number, input: unknown, o: RequestOptions): Promise<ToolOutcome & { storyboard?: Storyboard }> {
  const r = parseStoryboard(input);
  if (!r.ok) return { parts: [{ type: 'text', text: `The storyboard is not valid: ${r.error}. Fix it and call submit_storyboard again with the whole storyboard.` }], isError: true, detail: r.error };
  const sb = applyOptions(r.storyboard, o);
  await updateMessage(messageId, { kind: 'storyboard', storyboard: sb });
  const beats = sb.scenes.reduce((n, s) => n + s.beats.length, 0);
  return { parts: [{ type: 'text', text: 'Storyboard saved; the user will review it.' }], isError: false, detail: `${sb.scenes.length} scenes, ${beats} beats, ~${Math.round(sb.seconds)} s`, storyboard: sb };
}

const seenImages = (n: number) =>
  `[${n === 1 ? 'image' : `${n} images`} removed from the history: you already looked at ${n === 1 ? 'it' : 'them'}. Call contact_sheet or get_frames again if you need to see ${n === 1 ? 'it' : 'them'}.]`;

/**
 * Images returned by tools are sent once, with the result that returned them; before the next results go in, every
 * earlier tool image is replaced by a note. Images re-sent on every later call were most of a run's input tokens.
 * The request's own images (the current video's sheet, annotations) are not tool results and stay.
 * Done just before new results are added, so each call's cached prefix stays the same up to the latest results.
 */
function dropSeenImages(conversation: LlmMessage[]): void {
  for (const m of conversation) {
    if (m.role !== 'user') continue;
    for (const p of m.content) {
      if (p.type !== 'tool_result' || !p.content.some((c) => c.type === 'image')) continue;
      const n = p.content.filter((c) => c.type === 'image').length;
      p.content = [...p.content.filter((c) => c.type !== 'image'), { type: 'text', text: seenImages(n) }];
    }
  }
}

/** Provider SDKs often put a JSON blob in the message; show just its message. */
function humanError(raw: string, depth = 0): string {
  const i = raw.indexOf('{');
  if (i >= 0) {
    try {
      const j = JSON.parse(raw.slice(i)) as { error?: { message?: string; status?: string; code?: number } | string };
      const e = j.error;
      if (typeof e === 'string') return e;
      if (e?.message) return depth < 3 && e.message.includes('{') ? humanError(e.message, depth + 1) : `${e.message.trim()}${e.status ? ` (${e.status})` : ''}`;
    } catch {
      /* not json */
    }
  }
  return raw;
}

/** Test hook: run the loop with a given provider (no registry, no new assistant row). */
export const __runAgentForTest = runAgent;
