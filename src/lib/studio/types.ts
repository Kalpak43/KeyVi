import type { StoredUsage } from '@/db/schema';
/** Shared Studio types (client-safe: no server imports here). */

export interface Annotation {
  version: number; // version number the frame belongs to
  frame: number; // 0-based frame
  /** null = the whole frame. Otherwise a rectangle, normalised 0..1 of the canvas (x, y = top-left). */
  region: { x: number; y: number; w: number; h: number } | null;
  note?: string; // optional per-annotation remark
  /** When present the annotation covers frames `frame..toFrame` inclusive (toFrame > frame); region then means "this area during the span". */
  toFrame?: number;
}
export type SpanCover = { type: 'hold'; slide: number; partial: boolean } | { type: 'transition'; kind: string; from: number; to: number; partial: boolean };
/** What the server adds when it stores an annotation (derived from plan.json). */
export interface ResolvedAnnotation extends Annotation {
  time: number; // seconds
  slide: number | null; // 1-based slide visible in a hold; for a transition the outgoing slide
  segment: { type: 'hold'; slide: number } | { type: 'transition'; kind: string; from: number; to: number } | null; // 1-based slides
  imageUrl: string | null; // PNG of the frame with the region outlined (bucket URL); for a span: a contact sheet of the span
  /** spans only */
  toTime?: number;
  covers?: SpanCover[]; // every segment the span touches, in order (1-based slides)
}
export type AgentEvent =
  | { t: 'text'; text: string } // model prose, appended as it streams
  | {
      t: 'tool';
      id: string;
      name: string;
      summary: string; // e.g. "edit_file deck.html", "render"
      status: 'running' | 'ok' | 'error';
      detail?: string; // short result line / error
      imageUrl?: string; // contact_sheet / render: the sheet image (bucket URL)
    }
  | { t: 'version'; number: number; status: 'rendered' | 'failed' }
  | { t: 'pickup'; ids: number[] }; // requests sent with "Send now" and added to the running job
/**
 * How much model the request gets, named after driving: Steer (fast and cheap, you guide it closely), Cruise (a
 * stronger model, fewer corrections), Autopilot (the strongest model, for when it should get it right alone).
 * The server maps each tier to a model (`TIER_MODELS` in llm/index.ts); the UI never shows model names.
 */
export type Tier = 'steer' | 'cruise' | 'autopilot';
export const TIERS: { id: Tier; name: string; hint: string }[] = [
  { id: 'steer', name: 'Steer', hint: 'Fast and cheap. You guide it closely.' },
  { id: 'cruise', name: 'Cruise', hint: 'A stronger model. Fewer corrections.' },
  { id: 'autopilot', name: 'Autopilot', hint: 'The strongest model. About 5x the cost of Steer.' },
];
export const isTier = (v: unknown): v is Tier => v === 'steer' || v === 'cruise' || v === 'autopilot';
export const tierName = (t: string | null | undefined) => TIERS.find((x) => x.id === t)?.name ?? null;

/** Composer toggles sent with a request. */
export interface RequestOptions {
  narration: boolean; // a narrated voice-over
  sound: boolean; // music and sound effects
  plan: boolean; // a new video starts with a storyboard to approve
  tier: Tier; // how much model the run gets
}
export const DEFAULT_OPTIONS: RequestOptions = { narration: true, sound: true, plan: true, tier: 'steer' };

/** A storyboard frame (or a region of it) attached to a request: "change this, here". */
export interface BeatMark {
  storyboard: number; // the storyboard's assistant message id
  beat: number; // 1-based
  region: { x: number; y: number; w: number; h: number } | null; // normalised 0..1, null = the whole frame
}

/** One picture change of the storyboard. */
export interface StoryboardBeat {
  picture: string; // what is on screen (things, where)
  motion: string; // the change the viewer sees (the verb), camera included
  say?: string; // the narration line (narration on)
  words?: string; // on-screen words, if any (a name, a number)
  sfx?: string; // a sound effect name, if any
}
/** The planner's plan of a video, approved by the user before the builder starts. */
export interface Storyboard {
  title: string;
  idea: string; // the one visual idea that carries the film
  look: string; // palette, type, feel, in words
  format: string; // e.g. "Short 1080x1920"
  seconds: number; // estimated length
  narration: boolean;
  music: string | null; // a mood ("curious", "calm") or null
  sfx: boolean;
  scenes: { name: string; beats: StoryboardBeat[] }[];
  /** the draft: one frame per beat in order (null where none), set once the silent draft has rendered */
  frames?: (string | null)[];
  /** why frames and beats may not line up, or why there are no frames */
  draftNote?: string;
  /** bucket key of the draft gen.py the frames come from (the builder starts from it on approval) */
  draftKey?: string;
}

export interface MessageDTO {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  annotations: ResolvedAnnotation[] | null;
  baseVersion: number | null;
  target: 'studio' | 'mcp' | null;
  /** queued = waits for its own run; steer = "Send now", waits to be added to the running job */
  status: 'pending' | 'queued' | 'steer' | 'running' | 'done' | 'failed' | 'cancelled';
  pickedBy: number | null; // assistant message whose run took this steer message
  events: AgentEvent[];
  versionNumbers: number[];
  /** assistant messages run in Studio: tokens and cost of the run */
  usage: StoredUsage | null;
  kind: 'storyboard' | 'approve' | null;
  options: (Partial<RequestOptions> & { beats?: BeatMark[]; approves?: number }) | null;
  storyboard: Storyboard | null;
  /** kind 'storyboard': true once the user approved it (an 'approve' message points at it) */
  approved?: boolean;
  error: string | null;
  createdAt: string;
  finishedAt: string | null; // assistant messages that are done/failed/cancelled: when the run ended
}
export interface UploadDTO {
  id: number;
  path: string;
  size: number;
  contentType: string;
  url: string;
}
export interface VersionDTO {
  number: number;
  status: 'rendering' | 'rendered' | 'failed';
  note: string | null;
  entry: string;
  createdAt: string;
  error: string | null;
  result: { frames: number; width: number; height: number; fps: number; seconds: number; size: number } | null;
  warnings: number;
  errors: number;
  videoUrl: string | null;
  sheetUrl: string | null;
}
export interface ProjectState {
  project: { id: string; title: string; origin: 'mcp' | 'studio'; chatUrl: string | null };
  agent: { available: boolean; provider: 'gemini' | 'anthropic' | 'openai' | 'fake' | null; model: string | null };
  running: boolean; // an assistant message is `running`
  versions: VersionDTO[]; // newest first
  messages: MessageDTO[]; // oldest first
  uploads: UploadDTO[];
}
export interface TimelineSlide {
  slide: number; // 1-based
  clipStart: number;
  clipEnd: number; // frames, end exclusive
  holdStart: number;
  holdFrames: number;
  thumbFrame: number; // middle of the hold
  thumbUrl: string | null;
}
export interface TimelineSegment {
  type: 'hold' | 'transition';
  startFrame: number;
  frames: number;
  slide?: number; // hold, 1-based
  kind?: string;
  from?: number;
  to?: number; // transition, 1-based slides
}
export interface Timeline {
  version: number;
  fps: number;
  totalFrames: number;
  width: number;
  height: number;
  videoUrl: string;
  slides: TimelineSlide[];
  segments: TimelineSegment[];
}
