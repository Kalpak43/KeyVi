import { eq } from 'drizzle-orm';
import { artifacts, files, versions } from '@/db/schema';
import type { ArtifactKind, LintInfo, ResultInfo, Version } from '@/db/schema';
import { db } from './db';
import { classify, contentTypeFor } from './files';
import { reserveVersion, touchProject } from './projects';
import * as s2v from './s2v';
import { outputKey, publicUrl, putObject, sourceKey } from './storage';

export interface RenderRequest {
  projectId: string;
  entry: string;
  files: s2v.DeckFile[];
  note?: string;
  options?: s2v.DeckOptions;
}

export interface RenderLinks {
  video?: string;
  sheet?: string;
  plan?: string;
  measurements?: string;
}

export interface RenderReport {
  version: Version;
  outcome: s2v.RenderOutcome;
  links: RenderLinks;
  sheetPng?: Buffer;
}

const ARTIFACT_KINDS: Record<string, ArtifactKind> = {
  'video.mp4': 'video',
  'sheet.png': 'sheet',
  'plan.json': 'plan',
  'measurements.json': 'measurements',
};

function decode(f: s2v.DeckFile): Buffer {
  return f.encoding === 'base64' ? Buffer.from(f.content, 'base64') : Buffer.from(f.content, 'utf8');
}

async function inBatches<T>(items: T[], size: number, fn: (x: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

/**
 * Store the deck as the next version, render it with the s2v service, store what comes back.
 * A lint or render failure is stored too (status `failed`). Nothing is ever overwritten.
 */
export async function renderAndStore(req: RenderRequest): Promise<RenderReport> {
  const version = await reserveVersion(
    req.projectId,
    req.entry,
    req.note ?? null,
    (req.options as Record<string, unknown> | undefined) ?? null,
  );
  const n = version.number;

  try {
    // 1. the sources and assets, exactly as sent
    const decoded = req.files.map((f) => ({ path: f.path, bytes: decode(f) }));
    await inBatches(decoded, 8, async (f) => {
      await putObject(sourceKey(req.projectId, n, f.path), f.bytes, contentTypeFor(f.path));
    });
    await db()
      .insert(files)
      .values(
        decoded.map((f) => ({
          versionId: version.id,
          path: f.path,
          kind: classify(f.path),
          size: f.bytes.length,
          contentType: contentTypeFor(f.path),
          key: sourceKey(req.projectId, n, f.path),
        })),
      );

    // 2. render
    const outcome = await s2v.renderDeck({ entry: req.entry, files: req.files, options: req.options });

    if (!outcome.ok) {
      const lint: LintInfo = {
        errors: outcome.diagnostics.filter((d) => d.level === 'error').length,
        warnings: outcome.diagnostics.filter((d) => d.level === 'warning').length,
        diagnostics: outcome.diagnostics,
        report: outcome.report,
      };
      if (outcome.errors !== undefined) lint.errors = outcome.errors;
      if (outcome.warnings !== undefined) lint.warnings = outcome.warnings;
      const [row] = await db()
        .update(versions)
        .set({ status: 'failed', lint, error: `[${outcome.stage}] ${outcome.message}` })
        .where(eq(versions.id, version.id))
        .returning();
      await touchProject(req.projectId);
      return { version: row, outcome, links: {} };
    }

    // 3. the artifacts
    const links: RenderLinks = {};
    let sheetPng: Buffer | undefined;
    let videoSize = 0;
    const stored: (typeof artifacts.$inferInsert)[] = [];
    await inBatches(outcome.artifacts, 4, async (a) => {
      const kind = ARTIFACT_KINDS[a.name];
      if (!kind) return; // unknown artifact: ignore
      const bytes = Buffer.from(a.data, 'base64');
      const key = outputKey(req.projectId, n, a.name);
      await putObject(key, bytes, a.contentType);
      links[kind] = publicUrl(key);
      if (kind === 'sheet') sheetPng = bytes;
      if (kind === 'video') videoSize = bytes.length;
      stored.push({ versionId: version.id, kind, key, size: bytes.length, contentType: a.contentType });
    });
    if (stored.length) await db().insert(artifacts).values(stored);

    const lint: LintInfo = {
      errors: 0,
      warnings: outcome.diagnostics.filter((d) => d.level === 'warning').length,
      diagnostics: outcome.diagnostics,
    };
    // a deck with sound whose render came back without the mix: the render service is an old build (no Phase 9 audio)
    if (req.files.some((f) => f.path === 'audio/manifest.json') && !/\baudio:/.test(outcome.verified)) {
      outcome.verified += '; WARNING: the deck has narration, music or effects but the render service did not mix them (an s2v build without audio support): the video is silent';
      console.warn(`[render] ${req.projectId} v${n}: audio was prepared but the render has none (old s2v service?)`);
    }
    const result: ResultInfo = {
      frames: outcome.frames,
      width: outcome.width,
      height: outcome.height,
      fps: outcome.fps,
      seconds: outcome.seconds,
      renderSeconds: outcome.renderSeconds,
      verified: outcome.verified,
      versions: outcome.versions,
      size: videoSize,
    };
    const [row] = await db()
      .update(versions)
      .set({ status: 'rendered', lint, result })
      .where(eq(versions.id, version.id))
      .returning();
    await touchProject(req.projectId);
    return { version: row, outcome, links, sheetPng };
  } catch (e) {
    // storage / database trouble: keep the version, mark it failed
    const message = e instanceof Error ? e.message : String(e);
    const [row] = await db()
      .update(versions)
      .set({ status: 'failed', error: `[platform] ${message}` })
      .where(eq(versions.id, version.id))
      .returning();
    return {
      version: row,
      outcome: { ok: false, stage: 'transport', message, diagnostics: [] },
      links: {},
    };
  }
}
