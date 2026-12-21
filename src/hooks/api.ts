import { withBase } from '@/lib/base-path';
import type { Annotation, BeatMark, MessageDTO, ProjectState, RequestOptions, Tier, Timeline, UploadDTO } from '@/lib/studio/types';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) msg = body.error;
    } catch {
      /* not json */
    }
    throw new ApiError(msg, res.status);
  }
  return (await res.json()) as T;
}

const json = (body: unknown): RequestInit => ({
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  state: (id: string, signal?: AbortSignal) =>
    fetch(withBase(`/api/projects/${id}/state`), { cache: 'no-store', signal }).then((r) => parse<ProjectState>(r)),
  timeline: (id: string, version: number, signal?: AbortSignal) =>
    fetch(withBase(`/api/projects/${id}/versions/${version}/timeline`), { signal }).then((r) => parse<Timeline>(r)),
  createProject: (form: FormData) =>
    fetch(withBase('/api/projects'), { method: 'POST', body: form }).then((r) => parse<{ id: string }>(r)),
  sendMessage: (
    id: string,
    body: { text: string; annotations?: Annotation[]; baseVersion?: number; target?: 'studio' | 'mcp'; mode?: 'queue' | 'now'; options?: Partial<RequestOptions>; beats?: BeatMark[] },
  ) => fetch(withBase(`/api/projects/${id}/messages`), { method: 'POST', ...json(body) }).then((r) => parse<{ message: MessageDTO }>(r)),
  runPending: (id: string, messageId: number) =>
    fetch(withBase(`/api/projects/${id}/messages/${messageId}/run`), { method: 'POST' }).then((r) => parse<{ message: MessageDTO }>(r)),
  sendNow: (id: string, messageId: number) =>
    fetch(withBase(`/api/projects/${id}/messages/${messageId}/send-now`), { method: 'POST' }).then((r) => parse<{ message: MessageDTO }>(r)),
  removeMessage: (id: string, messageId: number) =>
    fetch(withBase(`/api/projects/${id}/messages/${messageId}`), { method: 'DELETE' }).then((r) => parse<{ ok: true }>(r)),
  approve: (id: string, messageId: number, tier?: Tier) =>
    fetch(withBase(`/api/projects/${id}/messages/${messageId}/approve`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(tier ? { tier } : {}),
    }).then((r) => parse<{ message: MessageDTO }>(r)),
  resumeQueue: (id: string) => fetch(withBase(`/api/projects/${id}/queue/resume`), { method: 'POST' }).then((r) => parse<{ message: MessageDTO }>(r)),
  cancel: (id: string) => fetch(withBase(`/api/projects/${id}/cancel`), { method: 'POST' }).then((r) => parse<{ ok: true }>(r)),
  patch: (id: string, body: { title?: string; chatUrl?: string | null }) =>
    fetch(withBase(`/api/projects/${id}`), { method: 'PATCH', ...json(body) }).then((r) => parse<{ ok: true }>(r)),
  upload: (id: string, files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    return fetch(withBase(`/api/projects/${id}/uploads`), { method: 'POST', body: form }).then((r) => parse<{ uploads: UploadDTO[] }>(r));
  },
  deleteUpload: (id: string, uploadId: number) =>
    fetch(withBase(`/api/projects/${id}/uploads/${uploadId}`), { method: 'DELETE' }).then((r) => parse<{ ok: true }>(r)),
};

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
