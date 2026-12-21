import { Agent, fetch as undiciFetch } from 'undici';
import { env } from './env';
import type { Diagnostic } from '@/db/schema';

/** Client for the s2v HTTP service (docs/SERVICE-API.md). */

export interface DeckFile {
  path: string;
  content: string;
  encoding?: 'utf8' | 'base64';
}
export interface DeckOptions {
  fps?: number;
  size?: string;
  hold?: number;
  transition?: string;
}
export interface DeckInput {
  entry: string;
  files: DeckFile[];
  options?: DeckOptions;
}
export interface SheetOptions {
  count?: number;
  columns?: number;
  width?: number;
}
export interface Artifact {
  name: string;
  contentType: string;
  size: number;
  data: string; // base64
}

export interface LintResult {
  ok: true;
  errors: number;
  warnings: number;
  diagnostics: Diagnostic[];
  report: string;
}

export type RenderOutcome =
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
      artifacts: Artifact[];
    }
  | {
      ok: false;
      stage: 'lint' | 'render' | 'verify' | 'transport' | 'gateway';
      message: string;
      errors?: number;
      warnings?: number;
      diagnostics: Diagnostic[];
      report?: string;
    };

export class S2vUnavailableError extends Error {}

// Renders of long decks run for many minutes before the service answers: Node's built-in fetch would give up after 5 min
// without response headers (undici's default headersTimeout/bodyTimeout), so s2v calls go through an agent with none.
const noTimeouts = new Agent({ headersTimeout: 0, bodyTimeout: 0 });

/** S2V_TOKEN as a bearer header (the render gateway needs it; the bare s2v service ignores it). */
function auth(): Record<string, string> {
  return env.s2vToken ? { authorization: `Bearer ${env.s2vToken}` } : {};
}

async function call<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  let res: Awaited<ReturnType<typeof undiciFetch>>;
  try {
    const headers = { ...(init?.headers as Record<string, string> | undefined), ...auth() };
    res = await undiciFetch(`${env.s2vUrl}${path}`, { ...(init as Parameters<typeof undiciFetch>[1]), headers, dispatcher: noTimeouts });
  } catch (e) {
    throw new S2vUnavailableError(
      `The s2v render service at ${env.s2vUrl} is not reachable (${e instanceof Error ? e.message : String(e)}).`,
    );
  }
  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = { ok: false, error: { code: 'bad_response', message: text.slice(0, 500) } };
  }
  return { status: res.status, body: body as T };
}

function post(path: string, payload: unknown) {
  return call<Record<string, unknown>>(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    // no timeout: renders of big decks take minutes (the service has none either)
  });
}

function apiError(body: Record<string, unknown>, status: number): string {
  const e = body.error as { code?: string; message?: string } | undefined;
  return `s2v service error (HTTP ${status}${e?.code ? `, ${e.code}` : ''}): ${e?.message ?? JSON.stringify(body).slice(0, 300)}`;
}

export async function guide(): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${env.s2vUrl}/guide`, { headers: auth() });
  } catch (e) {
    throw new S2vUnavailableError(
      `The s2v render service at ${env.s2vUrl} is not reachable (${e instanceof Error ? e.message : String(e)}).`,
    );
  }
  if (!res.ok) throw new Error(`GET /guide failed: HTTP ${res.status}`);
  return res.text();
}

export async function health(): Promise<Record<string, unknown>> {
  const { body } = await call<Record<string, unknown>>('/health');
  return body;
}

export async function lintDeck(input: DeckInput): Promise<LintResult> {
  const { status, body } = await post('/lint', input);
  if (status !== 200 || body.ok !== true) throw new Error(apiError(body, status));
  return body as unknown as LintResult;
}

/** The message of a render stopped by lint errors (also used for queued renders, so both paths store the same text). */
export const lintFailureMessage = (errors: number) => `The deck has ${errors} error${errors === 1 ? '' : 's'}; nothing was rendered.`;

export async function renderDeck(input: DeckInput, sheet?: SheetOptions): Promise<RenderOutcome> {
  let r;
  try {
    r = await post('/render', sheet ? { ...input, sheet } : input);
  } catch (e) {
    return {
      ok: false,
      stage: 'transport',
      message: e instanceof Error ? e.message : String(e),
      diagnostics: [],
    };
  }
  const { status, body } = r;
  if (status === 200 && body.ok === true) return body as unknown as RenderOutcome;
  if (status === 422 && body.ok === false) {
    const errors = (body.errors as number | undefined) ?? 0;
    return {
      ok: false,
      stage: 'lint',
      message: lintFailureMessage(errors),
      errors,
      warnings: body.warnings as number | undefined,
      diagnostics: (body.diagnostics as Diagnostic[] | undefined) ?? [],
      report: body.report as string | undefined,
    };
  }
  if (body.ok === false && typeof body.stage === 'string') {
    return {
      ok: false,
      stage: body.stage as 'render' | 'verify',
      message: (body.message as string | undefined) ?? 'render failed',
      diagnostics: (body.diagnostics as Diagnostic[] | undefined) ?? [],
    };
  }
  return { ok: false, stage: 'transport', message: apiError(body, status), diagnostics: [] };
}

export interface FrameImage {
  frame: number;
  time: number;
  png: string; // base64
}

export async function frames(opts: {
  videoUrl: string;
  frames?: number[];
  times?: number[];
  width?: number;
}): Promise<FrameImage[]> {
  const { status, body } = await post('/frames', opts);
  if (status !== 200 || body.ok !== true) throw new Error(apiError(body, status));
  return body.frames as FrameImage[];
}
