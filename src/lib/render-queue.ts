import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, asc, eq, inArray, isNull, lt, notInArray, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as schema from '@/db/schema';
import { artifacts, files, renderJobs, versions } from '@/db/schema';
import type { ArtifactKind, Diagnostic, LintInfo, RenderJob, ResultInfo, Version } from '@/db/schema';
import { db } from './db';
import { env } from './env';
import { touchProject } from './projects';
import { lintFailureMessage, type DeckInput, type SheetOptions } from './s2v';
import { deleteObject, outputKey, presignGet, presignPut, putObject } from './storage';
import { resolveRequests } from './studio/messages';

/**
 * The render queue (RENDER_MODE=queue, docs/HOSTING.md "Contract 2"). Jobs live in render_jobs; the render gateway runs
 * them and uploads the outputs straight to the bucket. No background loop: enqueue, job events, status polls (waitForVersion)
 * and the optional cron tick drive it.
 */

export const ARTIFACT_KINDS: Record<string, ArtifactKind> = {
  'video.mp4': 'video',
  'sheet.png': 'sheet',
  'plan.json': 'plan',
  'measurements.json': 'measurements',
};

const OUTPUTS: Record<string, string> = {
  'video.mp4': 'video/mp4',
  'sheet.png': 'image/png',
  'plan.json': 'application/json',
  'measurements.json': 'application/json',
};

const PRESIGN_SECONDS = 2 * 3600;
const MAX_ATTEMPTS = 3;
/** a job with no event for this long is checked with GET /jobs/:id */
const STALE_SECONDS = 90;
/** a dispatched job older than this fails even when the gateway cannot be asked (gone for good; Cloud Run's request cap) */
const MAX_JOB_SECONDS = 3600;
/** a failed hand-over is retried after this */
const RETRY_SECONDS = 15;
const GATEWAY_TIMEOUT_MS = 15_000;

/** An output the render produced, as stored (the direct path uploads it itself, the gateway reports it). */
export interface StoredArtifact {
  name: string;
  contentType: string;
  size: number;
}

/** A finished render, whichever path ran it. */
export type FinishedOutcome =
  | {
      ok: true;
      frames: number;
      width: number;
      height: number;
      fps: number;
      seconds: number;
      renderSeconds: number;
      versions: string;
      verified: string;
      diagnostics: Diagnostic[];
      artifacts: StoredArtifact[];
    }
  | {
      ok: false;
      stage: string;
      message: string;
      errors?: number;
      warnings?: number;
      diagnostics: Diagnostic[];
      report?: string;
    };

type Exec = Pick<NodePgDatabase<typeof schema>, 'insert' | 'update' | 'select'>;

export const hasAudio = (paths: string[]) => paths.includes('audio/manifest.json');

/**
 * A finished outcome → the version row (+ artifacts rows for the uploaded outputs). Shared by the direct and the queued path,
 * so both store exactly the same. Returns the row and the verify line as stored.
 */
export async function recordOutcome(
  x: Exec,
  version: Pick<Version, 'id' | 'projectId' | 'number'>,
  outcome: FinishedOutcome,
  audio: boolean,
): Promise<{ row: Version; verified?: string }> {
  if (!outcome.ok) {
    const lint: LintInfo = {
      errors: outcome.diagnostics.filter((d) => d.level === 'error').length,
      warnings: outcome.diagnostics.filter((d) => d.level === 'warning').length,
      diagnostics: outcome.diagnostics,
      report: outcome.report,
    };
    if (outcome.errors !== undefined) lint.errors = outcome.errors;
    if (outcome.warnings !== undefined) lint.warnings = outcome.warnings;
    const [row] = await x
      .update(versions)
      .set({ status: 'failed', lint, error: `[${outcome.stage}] ${outcome.message}` })
      .where(eq(versions.id, version.id))
      .returning();
    return { row };
  }

  const stored: (typeof artifacts.$inferInsert)[] = [];
  for (const a of outcome.artifacts) {
    const kind = ARTIFACT_KINDS[a.name];
    if (!kind) continue; // unknown artifact: ignore
    stored.push({ versionId: version.id, kind, key: outputKey(version.projectId, version.number, a.name), size: a.size, contentType: a.contentType });
  }
  if (stored.length) await x.insert(artifacts).values(stored).onConflictDoNothing();

  const lint: LintInfo = {
    errors: 0,
    warnings: outcome.diagnostics.filter((d) => d.level === 'warning').length,
    diagnostics: outcome.diagnostics,
  };
  let verified = outcome.verified;
  // a deck with sound whose render came back without the mix: the render service is an old build (no Phase 9 audio)
  if (audio && !/\baudio:/.test(verified)) {
    verified += '; WARNING: the deck has narration, music or effects but the render service did not mix them (an s2v build without audio support): the video is silent';
    console.warn(`[render] ${version.projectId} v${version.number}: audio was prepared but the render has none (old s2v service?)`);
  }
  const result: ResultInfo = {
    frames: outcome.frames,
    width: outcome.width,
    height: outcome.height,
    fps: outcome.fps,
    seconds: outcome.seconds,
    renderSeconds: outcome.renderSeconds,
    verified,
    versions: outcome.versions,
    size: stored.find((a) => a.kind === 'video')?.size ?? 0,
  };
  const [row] = await x.update(versions).set({ status: 'rendered', lint, result }).where(eq(versions.id, version.id)).returning();
  return { row, verified };
}

// ------------------------------------------------------------------ gateway

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

function tokenMatches(token: string, hash: string | null): boolean {
  if (!hash || !token) return false;
  const a = Buffer.from(sha256(token), 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

async function gateway(method: 'GET' | 'POST', path: string, payload?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const token = env.renderGatewayToken;
  const res = await fetch(`${env.renderGatewayUrl}${path}`, {
    method,
    headers: { ...(payload ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
  });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = { ok: false, error: { message: text.slice(0, 300) } };
  }
  return { status: res.status, body };
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const gatewayError = (status: number, body: Record<string, unknown>) =>
  `HTTP ${status}: ${(body.error as { message?: string } | undefined)?.message ?? JSON.stringify(body).slice(0, 200)}`;

// ------------------------------------------------------------------ enqueue / dispatch

/** Put the deck input in the bucket and queue the job, then try to hand it over. The version must be reserved and its sources stored. */
export async function enqueue(o: {
  version: Pick<Version, 'id' | 'projectId'>;
  input: DeckInput;
  sheet?: SheetOptions;
  resolves?: number[];
  report?: string;
}): Promise<RenderJob> {
  const id = `j_${randomBytes(12).toString('hex')}`;
  const inputKey = `jobs/${id}/input.json`;
  const body = o.sheet ? { ...o.input, sheet: o.sheet } : o.input;
  await putObject(inputKey, Buffer.from(JSON.stringify(body), 'utf8'), 'application/json');
  const [job] = await db()
    .insert(renderJobs)
    .values({
      id,
      versionId: o.version.id,
      projectId: o.version.projectId,
      inputKey,
      resolves: o.resolves?.length ? o.resolves : null,
      report: o.report || null,
      sheet: o.sheet ?? null,
    })
    .returning();
  await dispatch().catch((e) => console.error('[render-queue] dispatch failed', e));
  return job;
}

/** Take the oldest dispatchable queued job and mark it dispatched with a fresh callback token (hash stored). */
async function claim(tokenHash: string): Promise<RenderJob | undefined> {
  return db().transaction(async (tx) => {
    const [job] = await tx
      .select()
      .from(renderJobs)
      .where(
        and(
          eq(renderJobs.state, 'queued'),
          or(isNull(renderJobs.dispatchedAt), lt(renderJobs.dispatchedAt, sql.raw(`now() - interval '${RETRY_SECONDS} seconds'`))),
        ),
      )
      .orderBy(asc(renderJobs.createdAt))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!job) return undefined;
    const [row] = await tx
      .update(renderJobs)
      .set({ state: 'dispatched', dispatchedAt: new Date(), heartbeatAt: null, callbackTokenHash: tokenHash })
      .where(eq(renderJobs.id, job.id))
      .returning();
    return row;
  });
}

async function jobBody(job: RenderJob, token: string) {
  const [v] = await db().select({ number: versions.number }).from(versions).where(eq(versions.id, job.versionId));
  if (!v) throw new Error(`job ${job.id}: version ${job.versionId} is gone`);
  const outputs: Record<string, { url: string; contentType: string }> = {};
  await Promise.all(
    Object.entries(OUTPUTS).map(async ([name, contentType]) => {
      outputs[name] = { url: await presignPut(outputKey(job.projectId, v.number, name), contentType, PRESIGN_SECONDS), contentType };
    }),
  );
  return {
    id: job.id,
    input: { url: await presignGet(job.inputKey, PRESIGN_SECONDS) },
    outputs,
    callback: { url: `${env.renderCallbackUrl}/api/render-jobs/${encodeURIComponent(job.id)}/events`, token },
  };
}

/** A hand-over that did not work: back to queued (retried after RETRY_SECONDS); the third one fails the job. */
async function dispatchFailed(job: RenderJob, why: string): Promise<void> {
  const [row] = await db()
    .update(renderJobs)
    .set({ state: 'queued', attempts: sql`${renderJobs.attempts} + 1`, dispatchedAt: new Date() })
    .where(and(eq(renderJobs.id, job.id), eq(renderJobs.state, 'dispatched')))
    .returning();
  console.warn(`[render-queue] ${job.id}: dispatch failed (${why})`);
  if (row && row.attempts >= MAX_ATTEMPTS) await failJob(row.id, `the render gateway at ${env.renderGatewayUrl} did not take the job after ${row.attempts} attempts (${why})`);
}

/** Hand queued jobs to the gateway, oldest first, until it is busy, unreachable or none are left. Returns how many it took. */
export async function dispatch(max = 4): Promise<number> {
  let taken = 0;
  for (let i = 0; i < max; i++) {
    const token = randomBytes(24).toString('base64url');
    const job = await claim(sha256(token));
    if (!job) break;
    let r: Awaited<ReturnType<typeof gateway>>;
    try {
      r = await gateway('POST', '/jobs', await jobBody(job, token));
    } catch (e) {
      await dispatchFailed(job, errText(e));
      break; // unreachable: try again later
    }
    if ((r.status === 202 || r.status === 200) && r.body.ok !== false) {
      taken++;
      // already known to the gateway and finished (re-dispatch after a lost reply)
      if (r.status === 200 && (r.body.state === 'done' || r.body.state === 'failed')) await finalize(job.id, r.body.result ?? missingResult(r.body.state));
      continue;
    }
    if (r.status === 429) {
      await db()
        .update(renderJobs)
        .set({ state: 'queued', dispatchedAt: null })
        .where(and(eq(renderJobs.id, job.id), eq(renderJobs.state, 'dispatched')));
      break; // busy: the next event or poll dispatches it
    }
    await dispatchFailed(job, gatewayError(r.status, r.body));
    break;
  }
  return taken;
}

// ------------------------------------------------------------------ reconcile

const missingResult = (state: unknown) => ({ ok: false, stage: 'gateway', message: `the render gateway reported the job ${String(state)} without a result`, diagnostics: [] });

/** Jobs without an event for STALE_SECONDS, checked with GET /jobs/:id: finished → finalize; unknown (404) → queued again. */
export async function reconcile(): Promise<number> {
  const stale = await db()
    .select()
    .from(renderJobs)
    .where(
      and(
        inArray(renderJobs.state, ['dispatched', 'running']),
        lt(sql`coalesce(${renderJobs.heartbeatAt}, ${renderJobs.dispatchedAt})`, sql.raw(`now() - interval '${STALE_SECONDS} seconds'`)),
      ),
    )
    .orderBy(asc(renderJobs.createdAt))
    .limit(20);
  let n = 0;
  for (const job of stale) {
    let r: Awaited<ReturnType<typeof gateway>>;
    try {
      r = await gateway('GET', `/jobs/${encodeURIComponent(job.id)}`);
    } catch {
      // gateway unreachable: keep waiting, up to MAX_JOB_SECONDS after the dispatch
      const since = job.dispatchedAt ? (Date.now() - job.dispatchedAt.getTime()) / 1000 : 0;
      if (since > MAX_JOB_SECONDS) await failJob(job.id, `the render gateway has not answered for ${Math.round(since / 60)} min`);
      continue;
    }
    n++;
    const stillOpen = and(eq(renderJobs.id, job.id), inArray(renderJobs.state, ['dispatched', 'running']));
    if (r.status === 404) {
      const [row] = await db()
        .update(renderJobs)
        .set({ state: 'queued', attempts: sql`${renderJobs.attempts} + 1`, dispatchedAt: null, heartbeatAt: null })
        .where(stillOpen)
        .returning();
      console.warn(`[render-queue] ${job.id}: unknown to the gateway (lost), queued again`);
      if (row && row.attempts >= MAX_ATTEMPTS) await failJob(row.id, `the render gateway lost the job ${row.attempts} times`);
    } else if (r.status === 200 && (r.body.state === 'done' || r.body.state === 'failed')) {
      await finalize(job.id, r.body.result ?? missingResult(r.body.state));
    } else if (r.status === 200) {
      await db()
        .update(renderJobs)
        .set({ heartbeatAt: new Date(), ...(r.body.state === 'running' ? { state: 'running' as const } : {}) })
        .where(stillOpen);
    }
  }
  return n;
}

/** Reconcile, then dispatch (the cron tick, and now and then while someone waits). */
export async function tick(): Promise<{ reconciled: number; dispatched: number }> {
  const reconciled = await reconcile();
  const dispatched = await dispatch();
  return { reconciled, dispatched };
}

// ------------------------------------------------------------------ finalize

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
const optNum = (x: unknown) => (typeof x === 'number' ? x : undefined);
const str = (x: unknown) => (typeof x === 'string' ? x : '');

/** The gateway's job result (s2v's body without artifact data, or a failure) as a FinishedOutcome. */
export function toOutcome(result: unknown): FinishedOutcome {
  const o = (result && typeof result === 'object' ? result : {}) as Record<string, unknown>;
  const diagnostics = Array.isArray(o.diagnostics) ? (o.diagnostics as Diagnostic[]) : [];
  if (o.ok === true) {
    const arts = Array.isArray(o.artifacts) ? (o.artifacts as Record<string, unknown>[]) : [];
    return {
      ok: true,
      frames: num(o.frames),
      width: num(o.width),
      height: num(o.height),
      fps: num(o.fps),
      seconds: num(o.seconds),
      renderSeconds: num(o.renderSeconds),
      versions: str(o.versions),
      verified: str(o.verified),
      diagnostics,
      artifacts: arts.filter((a) => typeof a?.name === 'string').map((a) => ({ name: a.name as string, contentType: str(a.contentType) || OUTPUTS[a.name as string] || 'application/octet-stream', size: num(a.size) })),
    };
  }
  const stage = str(o.stage) || 'gateway';
  const errors = optNum(o.errors);
  return {
    ok: false,
    stage,
    // the same text as the direct path (s2v.renderDeck) for a deck with errors
    message: stage === 'lint' ? lintFailureMessage(errors ?? 0) : str(o.message) || 'render failed',
    errors,
    warnings: optNum(o.warnings),
    diagnostics,
    report: typeof o.report === 'string' ? o.report : undefined,
  };
}

/**
 * End a job with the gateway's result: version rendered / failed (as the direct path writes it), artifacts rows, edit requests
 * resolved, input deleted. Idempotent: a job that already ended is left alone (returns null).
 */
export async function finalize(jobId: string, result: unknown): Promise<RenderJob | null> {
  const outcome = toOutcome(result);
  const ended = await db().transaction(async (tx) => {
    const [job] = await tx
      .update(renderJobs)
      .set({ state: outcome.ok ? 'done' : 'failed', finishedAt: new Date(), error: outcome.ok ? null : `[${outcome.stage}] ${outcome.message}` })
      .where(and(eq(renderJobs.id, jobId), notInArray(renderJobs.state, ['done', 'failed'])))
      .returning();
    if (!job) return null;
    const [v] = await tx.select().from(versions).where(eq(versions.id, job.versionId));
    if (!v) return null;
    const audio = await tx
      .select({ path: files.path })
      .from(files)
      .where(and(eq(files.versionId, v.id), eq(files.path, 'audio/manifest.json')))
      .limit(1);
    await recordOutcome(tx, v, outcome, audio.length > 0);
    return { job, number: v.number };
  });
  if (!ended) return null;
  const { job, number } = ended;
  await touchProject(job.projectId).catch(() => {});
  if (outcome.ok && job.resolves?.length) {
    await resolveRequests(job.projectId, job.resolves, number).catch((e) => console.error(`[render-queue] ${job.id}: resolving edit requests failed`, e));
  }
  await deleteObject(job.inputKey).catch(() => {});
  return job;
}

/** Fail a job that never got a result (gateway unreachable or losing it). */
export function failJob(jobId: string, message: string): Promise<RenderJob | null> {
  return finalize(jobId, { ok: false, stage: 'gateway', message, diagnostics: [] });
}

// ------------------------------------------------------------------ events

export type JobEvent = { id?: string; state?: string; at?: string; result?: unknown };

/** A job event from the gateway (POST /api/render-jobs/:id/events). The bearer token must match the job's callback token. */
export async function handleEvent(jobId: string, token: string, ev: JobEvent): Promise<{ status: number; body: Record<string, unknown> }> {
  const [job] = await db().select().from(renderJobs).where(eq(renderJobs.id, jobId));
  if (!job || !tokenMatches(token, job.callbackTokenHash)) return { status: 401, body: { ok: false, error: 'unauthorized' } };
  if (ev.id !== undefined && ev.id !== jobId) return { status: 400, body: { ok: false, error: 'id does not match the URL' } };
  if (ev.state === 'running') {
    await db()
      .update(renderJobs)
      .set({ state: 'running', heartbeatAt: new Date() })
      .where(and(eq(renderJobs.id, jobId), inArray(renderJobs.state, ['queued', 'dispatched', 'running'])));
    return { status: 200, body: { ok: true } };
  }
  if (ev.state === 'done' || ev.state === 'failed') {
    let result = ev.result;
    if (result === undefined) {
      try {
        const r = await gateway('GET', `/jobs/${encodeURIComponent(jobId)}`);
        result = r.status === 200 ? r.body.result : undefined;
      } catch {
        /* fall through */
      }
    }
    await finalize(jobId, result ?? missingResult(ev.state));
    await dispatch().catch((e) => console.error('[render-queue] dispatch failed', e));
    return { status: 200, body: { ok: true } };
  }
  return { status: 400, body: { ok: false, error: 'state must be running, done or failed' } };
}

// ------------------------------------------------------------------ waiting

export async function jobOfVersion(versionId: number): Promise<RenderJob | undefined> {
  const [job] = await db().select().from(renderJobs).where(eq(renderJobs.versionId, versionId));
  return job;
}

/**
 * Poll the version (every 1.5 s) until it leaves 'rendering' or `ms` pass; every ~15 s run a tick, so the queue moves even
 * without callbacks. Returns the version as last read.
 */
export async function waitForVersion(versionId: number, ms: number): Promise<Version | undefined> {
  const end = Date.now() + ms;
  for (let i = 0; ; i++) {
    const [v] = await db().select().from(versions).where(eq(versions.id, versionId));
    const left = end - Date.now();
    if (!v || v.status !== 'rendering' || left <= 0) return v;
    if (i % 10 === 9) await tick().catch((e) => console.error('[render-queue] tick failed', e));
    await new Promise((r) => setTimeout(r, Math.min(1500, left)));
  }
}
