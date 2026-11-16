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

export const projectsRelations = relations(projects, ({ many }) => ({ versions: many(versions) }));
export const versionsRelations = relations(versions, ({ one, many }) => ({
  project: one(projects, { fields: [versions.projectId], references: [projects.id] }),
  files: many(files),
  artifacts: many(artifacts),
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
