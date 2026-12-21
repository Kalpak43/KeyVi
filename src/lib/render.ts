import { and, eq, inArray, sql } from 'drizzle-orm';
import { files, messages, versions } from '@/db/schema';
import type { Version } from '@/db/schema';
import { db } from './db';
import { env } from './env';
import { classify, contentTypeFor } from './files';
import { reserveVersion, touchProject, versionArtifacts } from './projects';
import { ARTIFACT_KINDS, enqueue, hasAudio, jobOfVersion, recordOutcome, waitForVersion, type StoredArtifact } from './render-queue';
import * as s2v from './s2v';
import { getObjectOrNull, outputKey, publicUrl, putObject, sourceKey } from './storage';
import { resolveRequests } from './studio/messages';

export interface RenderRequest {
  projectId: string;
  entry: string;
  files: s2v.DeckFile[];
  note?: string;
  options?: s2v.DeckOptions;
  /** edit requests (MCP) to mark done when the render succeeds */
  resolves?: number[];
  /** text shown before the result (generator and sound reports); kept with a queued job for get_render */
  report?: string;
  sheet?: s2v.SheetOptions;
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
  /** the edit requests asked for (resolves) and those marked done with this version */
  requested?: number[];
  resolved?: number[];
  /** a queued job's report (RenderRequest.report) */
  report?: string;
}

/** A queued render still running when the wait ended. */
export interface PendingRender {
  pending: Version;
}

/** How long Studio and effect previews wait for a queued render. */
const LONG_WAIT_MS = 30 * 60_000;

function decode(f: s2v.DeckFile): Buffer {
  return f.encoding === 'base64' ? Buffer.from(f.content, 'base64') : Buffer.from(f.content, 'utf8');
}

async function inBatches<T>(items: T[], size: number, fn: (x: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

const reserve = (req: RenderRequest) =>
  reserveVersion(req.projectId, req.entry, req.note ?? null, (req.options as Record<string, unknown> | undefined) ?? null);

/** The sources and assets, exactly as sent. */
async function storeSources(req: RenderRequest, version: Version): Promise<void> {
  const n = version.number;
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
}

/** Storage / database trouble: keep the version, mark it failed. */
async function platformFailure(version: Version, e: unknown): Promise<RenderReport> {
  const message = e instanceof Error ? e.message : String(e);
  const [row] = await db()
    .update(versions)
    .set({ status: 'failed', error: `[platform] ${message}` })
    .where(eq(versions.id, version.id))
    .returning();
  return { version: row, outcome: { ok: false, stage: 'transport', message, diagnostics: [] }, links: {} };
}

/** RENDER_MODE=direct: render with the s2v service in this request and store what comes back. */
async function renderDirect(req: RenderRequest): Promise<RenderReport> {
  const version = await reserve(req);
  const n = version.number;

  try {
    await storeSources(req, version);

    const outcome = await s2v.renderDeck({ entry: req.entry, files: req.files, options: req.options }, req.sheet);

    if (!outcome.ok) {
      const { row } = await recordOutcome(db(), version, outcome, false);
      await touchProject(req.projectId);
      return { version: row, outcome, links: {} };
    }

    // the artifacts
    const links: RenderLinks = {};
    let sheetPng: Buffer | undefined;
    const uploaded: StoredArtifact[] = [];
    await inBatches(outcome.artifacts, 4, async (a) => {
      const kind = ARTIFACT_KINDS[a.name];
      if (!kind) return; // unknown artifact: ignore
      const bytes = Buffer.from(a.data, 'base64');
      const key = outputKey(req.projectId, n, a.name);
      await putObject(key, bytes, a.contentType);
      links[kind] = publicUrl(key);
      if (kind === 'sheet') sheetPng = bytes;
      uploaded.push({ name: a.name, contentType: a.contentType, size: bytes.length });
    });
    const { row, verified } = await recordOutcome(db(), version, { ...outcome, artifacts: uploaded }, hasAudio(req.files.map((f) => f.path)));
    outcome.verified = verified ?? outcome.verified;
    await touchProject(req.projectId);
    return { version: row, outcome, links, sheetPng };
  } catch (e) {
    return platformFailure(version, e);
  }
}

/** RENDER_MODE=queue: reserve the version, store the sources, queue the job. A report when it failed before being queued. */
async function enqueueRender(req: RenderRequest): Promise<{ version: Version } | { report: RenderReport }> {
  const version = await reserve(req);
  try {
    await storeSources(req, version);
    await enqueue({
      version,
      input: { entry: req.entry, files: req.files, options: req.options },
      sheet: req.sheet,
      resolves: req.resolves,
      report: req.report,
    });
    return { version };
  } catch (e) {
    return { report: { ...(await platformFailure(version, e)), requested: req.resolves } };
  }
}

/** Edit requests of `ids` marked done with version `n` (the queue resolves them at finalize). */
async function resolvedWith(projectId: string, ids: number[], n: number): Promise<number[]> {
  if (!ids.length) return [];
  const rows = await db()
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.projectId, projectId),
        inArray(messages.id, ids),
        eq(messages.status, 'done'),
        sql`${messages.versionNumbers} @> ${JSON.stringify([n])}::jsonb`,
      ),
    );
  return rows.map((r) => r.id);
}

const KIND_NAMES = Object.fromEntries(Object.entries(ARTIFACT_KINDS).map(([name, kind]) => [kind, name]));

/**
 * A stored version as a RenderReport (what the direct path returns). `full` also reads plan.json and measurements.json into
 * the outcome's artifacts (Studio's layout check uses them); the video's data is always empty.
 */
export async function reportOf(v: Version, full = false): Promise<RenderReport> {
  const [arts, job] = await Promise.all([versionArtifacts(v.id), jobOfVersion(v.id)]);
  const requested = job?.resolves ?? undefined;
  const report = job?.report ?? undefined;
  if (v.status !== 'rendered' || !v.result) {
    const m = /^\[(\w+)\] ([\s\S]*)$/.exec(v.error ?? '');
    const stage = (m ? (m[1] === 'platform' ? 'transport' : m[1]) : 'transport') as 'lint' | 'render' | 'verify' | 'transport' | 'gateway';
    const message = v.status === 'rendering' ? `version ${v.number} is still rendering` : m ? m[2] : (v.error ?? 'render failed');
    return {
      version: v,
      outcome: { ok: false, stage, message, errors: v.lint?.errors, warnings: v.lint?.warnings, diagnostics: v.lint?.diagnostics ?? [], report: v.lint?.report },
      links: {},
      requested,
      report,
    };
  }
  const links: RenderLinks = {};
  let sheetPng: Buffer | undefined;
  const artifacts: s2v.Artifact[] = [];
  await Promise.all(
    arts.map(async (a) => {
      links[a.kind] = publicUrl(a.key);
      let data = '';
      if (a.kind === 'sheet') {
        sheetPng = (await getObjectOrNull(a.key)) ?? undefined;
        data = sheetPng?.toString('base64') ?? '';
      } else if (full && a.kind !== 'video') data = (await getObjectOrNull(a.key))?.toString('base64') ?? '';
      artifacts.push({ name: KIND_NAMES[a.kind] ?? a.kind, contentType: a.contentType, size: a.size, data });
    }),
  );
  const r = v.result;
  return {
    version: v,
    outcome: {
      ok: true,
      frames: r.frames,
      width: r.width,
      height: r.height,
      fps: r.fps,
      seconds: r.seconds,
      renderSeconds: r.renderSeconds,
      versions: r.versions,
      verified: r.verified,
      diagnostics: v.lint?.diagnostics ?? [],
      artifacts,
    },
    links,
    sheetPng,
    requested,
    resolved: requested?.length ? await resolvedWith(v.projectId, requested, v.number) : undefined,
    report,
  };
}

/**
 * Store the deck as the next version, render it with the s2v service, store what comes back.
 * A lint or render failure is stored too (status `failed`). Nothing is ever overwritten.
 * Queue mode: the render runs as a job (render-queue.ts) and this waits for it (up to 30 min).
 */
export async function renderAndStore(req: RenderRequest): Promise<RenderReport> {
  if (env.renderMode === 'queue') {
    const q = await enqueueRender(req);
    if ('report' in q) return q.report;
    const v = (await waitForVersion(q.version.id, LONG_WAIT_MS)) ?? q.version;
    return reportOf(v, true);
  }
  const r = await renderDirect(req);
  if (req.resolves?.length) {
    r.requested = req.resolves;
    if (r.outcome.ok) r.resolved = await resolveRequests(req.projectId, req.resolves, r.version.number);
  }
  return r;
}

/** For MCP: like renderAndStore, but a queued render is waited for only RENDER_WAIT_SECONDS; then it is pending (see awaitRender). */
export async function renderOrPending(req: RenderRequest): Promise<RenderReport | PendingRender> {
  if (env.renderMode !== 'queue') return renderAndStore(req);
  const q = await enqueueRender(req);
  if ('report' in q) return q.report;
  const v = (await waitForVersion(q.version.id, env.renderWaitSeconds * 1000)) ?? q.version;
  return v.status === 'rendering' ? { pending: v } : reportOf(v);
}

/** A stored version's render (get_render): waits up to RENDER_WAIT_SECONDS while a queued render runs. */
export async function awaitRender(v: Version): Promise<RenderReport | PendingRender> {
  if (v.status === 'rendering' && env.renderMode === 'queue') v = (await waitForVersion(v.id, env.renderWaitSeconds * 1000)) ?? v;
  return v.status === 'rendering' ? { pending: v } : reportOf(v);
}
