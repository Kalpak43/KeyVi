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
