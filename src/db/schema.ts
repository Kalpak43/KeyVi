import { relations } from 'drizzle-orm';
import {
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

/** One project per chat. The only editable field in the UI is `chat_url`. */
export const projects = pgTable('projects', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  chatUrl: text('chat_url'),
  /** 'mcp': made in a Claude chat; 'studio': made in the web editor. */
  origin: text('origin').$type<'mcp' | 'studio'>().notNull().default('mcp'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Diagnostic = { level: 'error' | 'warning'; code: string; message: string; slide?: number };

export type LintInfo = {
  errors: number;
  warnings: number;
  diagnostics: Diagnostic[];
  report?: string;
};

export type ResultInfo = {
  frames: number;
  width: number;
  height: number;
  fps: number;
  seconds: number;
  renderSeconds: number;
  verified: string;
  versions: string;
  size: number; // bytes of video.mp4
};

export type VersionStatus = 'rendering' | 'rendered' | 'failed';

/** Every render is a new version; nothing is overwritten. */
export const versions = pgTable(
  'versions',
  {
    id: serial('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    note: text('note'),
    entry: text('entry').notNull(),
    options: jsonb('options').$type<Record<string, unknown>>(),
    status: text('status').$type<VersionStatus>().notNull().default('rendering'),
    lint: jsonb('lint').$type<LintInfo>(),
    result: jsonb('result').$type<ResultInfo>(),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('versions_project_number').on(t.projectId, t.number), index('versions_project_idx').on(t.projectId)],
);

/** Files the model sent: text sources and binary assets. */
export const files = pgTable(
  'files',
  {
    versionId: integer('version_id')
      .notNull()
      .references(() => versions.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    kind: text('kind').$type<'source' | 'asset'>().notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    contentType: text('content_type').notNull(),
    key: text('key').notNull(),
  },
  (t) => [primaryKey({ columns: [t.versionId, t.path] })],
);

export type ArtifactKind = 'video' | 'sheet' | 'plan' | 'measurements';

/** What the s2v service produced. */
export const artifacts = pgTable(
  'artifacts',
  {
    versionId: integer('version_id')
      .notNull()
      .references(() => versions.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ArtifactKind>().notNull(),
    key: text('key').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    contentType: text('content_type').notNull(),
  },
  (t) => [primaryKey({ columns: [t.versionId, t.kind] })],
);

/** User-provided assets of a project; always present in the workspace at `path` (assets/<name>). */
export const uploads = pgTable(
  'uploads',
  {
    id: serial('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    contentType: text('content_type').notNull(),
    key: text('key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uploads_project_path').on(t.projectId, t.path), index('uploads_project_idx').on(t.projectId)],
);

export type StoredAnnotation = {
  version: number;
  frame: number;
  region: { x: number; y: number; w: number; h: number } | null;
  note?: string;
  toFrame?: number;
  toTime?: number;
  covers?: Array<{ type: 'hold'; slide: number; partial: boolean } | { type: 'transition'; kind: string; from: number; to: number; partial: boolean }>;
  time: number;
  slide: number | null;
  segment: { type: 'hold'; slide: number } | { type: 'transition'; kind: string; from: number; to: number } | null;
  imageUrl: string | null;
  /** bucket keys (server-side only; the DTO exposes imageUrl) */
  imageKey?: string | null;
  cropKey?: string | null;
  /** spans: the start frame with the region outlined (the sheet is imageKey) */
  startKey?: string | null;
};
export type StoredEvent =
  | { t: 'text'; text: string }
  | { t: 'tool'; id: string; name: string; summary: string; status: 'running' | 'ok' | 'error'; detail?: string; imageUrl?: string }
  | { t: 'version'; number: number; status: 'rendered' | 'failed' }
  | { t: 'pickup'; ids: number[] };

/** Tokens a Studio run used, summed over its model calls (`turns` holds each call). `input` includes `cached`. */
export interface StoredUsage {
  provider: string;
  model: string;
  /** the request's tier (runs before 2026-12-13 have none) */
  tier?: string;
  calls: number;
  input: number;
  cached: number;
  output: number;
  thoughts: number;
  /** USD from the model's prices (usage.ts: LLM_PRICE_* for the Steer model, a table for the others); null when unknown */
  costUsd: number | null;
  turns: { input: number; cached: number; output: number; thoughts: number }[];
}

/** What a request asks for besides its text (Studio composer toggles). Missing fields mean "on". */
export type StoredOptions = {
  narration?: boolean;
  sound?: boolean;
  plan?: boolean;
  /** steer | cruise | autopilot (missing = steer) */
  tier?: import('@/lib/studio/types').Tier;
  /** kind 'approve': the storyboard message it approves */
  approves?: number;
  /** storyboard frames (or regions of them) the request points at */
  beats?: import('@/lib/studio/types').BeatMark[];
};

/** A planner's storyboard (types in src/lib/studio/types.ts, `Storyboard`); stored as JSON on its assistant message. */
export type StoredStoryboard = import('@/lib/studio/types').Storyboard;

/** The conversation of the Studio editor (and the requests handed to a Claude chat over MCP). */
export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    role: text('role').$type<'user' | 'assistant'>().notNull(),
    text: text('text').notNull().default(''),
    annotations: jsonb('annotations').$type<StoredAnnotation[] | null>(),
    baseVersion: integer('base_version'),
    target: text('target').$type<'studio' | 'mcp'>(),
    status: text('status').$type<'pending' | 'queued' | 'steer' | 'running' | 'done' | 'failed' | 'cancelled'>().notNull(),
    /** user messages added to a running run (steer): the assistant message that took them */
    pickedBy: integer('picked_by'),
    events: jsonb('events').$type<StoredEvent[]>(),
    versionNumbers: jsonb('version_numbers').$type<number[]>(),
    usage: jsonb('usage').$type<StoredUsage | null>(),
    /** null = an ordinary message; 'storyboard' = a planner run's answer (assistant); 'approve' = approving one (user) */
    kind: text('kind').$type<'storyboard' | 'approve' | null>(),
    /** user messages: narration / music and sound effects / plan first */
    options: jsonb('options').$type<StoredOptions | null>(),
    /** kind 'storyboard': the storyboard the planner submitted */
    storyboard: jsonb('storyboard').$type<StoredStoryboard | null>(),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('messages_project_idx').on(t.projectId)],
);

export type EffectStatus = 'proposed' | 'approved' | 'rejected';
export type EffectParam = {
  type: 'number' | 'string' | 'color' | 'boolean' | 'enum';
  default: number | string | boolean;
  description: string;
  min?: number;
  max?: number;
  options?: string[];
};

/**
 * Reusable visual effects (src/lib/effects.ts): a named, versioned Python `expand()` that turns an element marked
 * `data-effect="name"` into plain deck markup and CSS. Saved from a video, previewed, and usable only once the user
 * approves it. A new version never changes an old one, so decks pinned to `name@N` render the same forever.
 */
export const effects = pgTable(
  'effects',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    version: integer('version').notNull(),
    description: text('description').notNull(),
    params: jsonb('params').$type<Record<string, EffectParam>>().notNull(),
    code: text('code').notNull(),
    status: text('status').$type<EffectStatus>().notNull().default('proposed'),
    /** sample markup the preview was rendered with */
    sample: text('sample').notNull(),
    previewProjectId: text('preview_project_id'),
    previewVersion: integer('preview_version'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => [unique('effects_name_version').on(t.name, t.version), index('effects_name_idx').on(t.name)],
);
export type Effect = typeof effects.$inferSelect;

export type RenderJobState = 'queued' | 'dispatched' | 'running' | 'done' | 'failed';

/**
 * Queued renders (RENDER_MODE=queue, docs/HOSTING.md "Contract 2"): one job per version, run by the render gateway, which
 * reads `input_key` and uploads the outputs to the bucket. The version stays 'rendering' until the job ends.
 */
export const renderJobs = pgTable(
  'render_jobs',
  {
    /** j_ + random */
    id: text('id').primaryKey(),
    versionId: integer('version_id')
      .notNull()
      .unique('render_jobs_version')
      .references(() => versions.id, { onDelete: 'cascade' }),
    projectId: text('project_id').notNull(),
    state: text('state').$type<RenderJobState>().notNull().default('queued'),
    /** failed hand-overs: dispatch errors and jobs the gateway lost; 3 fail the job */
    attempts: integer('attempts').notNull().default(0),
    /** bucket key of the DeckInput JSON (jobs/<id>/input.json), deleted when the job ends */
    inputKey: text('input_key').notNull(),
    /** sha256 hex of the callback token of the latest dispatch */
    callbackTokenHash: text('callback_token_hash'),
    /** edit requests to mark done when the render succeeds */
    resolves: jsonb('resolves').$type<number[]>(),
    /** text shown before the result (generator and sound reports) */
    report: text('report'),
    /** contact sheet options passed to s2v */
    sheet: jsonb('sheet').$type<{ count?: number; columns?: number; width?: number }>(),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('render_jobs_state_idx').on(t.state, t.createdAt)],
);
export type RenderJob = typeof renderJobs.$inferSelect;

export const projectsRelations = relations(projects, ({ many }) => ({ versions: many(versions), uploads: many(uploads), messages: many(messages) }));
export const versionsRelations = relations(versions, ({ one, many }) => ({
  project: one(projects, { fields: [versions.projectId], references: [projects.id] }),
  files: many(files),
  artifacts: many(artifacts),
  job: one(renderJobs),
}));
export const renderJobsRelations = relations(renderJobs, ({ one }) => ({
  version: one(versions, { fields: [renderJobs.versionId], references: [versions.id] }),
}));
export const filesRelations = relations(files, ({ one }) => ({
  version: one(versions, { fields: [files.versionId], references: [versions.id] }),
}));
export const artifactsRelations = relations(artifacts, ({ one }) => ({
  version: one(versions, { fields: [artifacts.versionId], references: [versions.id] }),
}));

export type Project = typeof projects.$inferSelect;
export type Version = typeof versions.$inferSelect;
export type FileRow = typeof files.$inferSelect;
export type ArtifactRow = typeof artifacts.$inferSelect;
export type UploadRow = typeof uploads.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
