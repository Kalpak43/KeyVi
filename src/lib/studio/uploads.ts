import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { uploads } from '@/db/schema';
import type { UploadRow } from '@/db/schema';
import { db } from '../db';
import { contentTypeFor } from '../files';
import { deleteObject, getObject, publicUrl, putObject, uploadKey } from '../storage';
import { touchProject } from '../projects';
import type { UploadDTO } from './types';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** "assets/<name>": A-Z a-z 0-9 . _ - kept, anything else becomes "-". */
export function uploadPathFor(fileName: string): string {
  const base = path.posix.basename(fileName.replace(/\\/g, '/')).trim();
  let clean = base.replace(/[^A-Za-z0-9._-]/g, '-').replace(/^\.+/, '');
  if (!clean) clean = 'file';
  if (clean.length > 120) {
    const ext = path.posix.extname(clean).slice(0, 12);
    clean = clean.slice(0, 120 - ext.length) + ext;
  }
  return `assets/${clean}`;
}

export const uploadDto = (u: UploadRow): UploadDTO => ({
  id: u.id,
  path: u.path,
  size: u.size,
  contentType: u.contentType,
  url: publicUrl(u.key),
});

export async function listUploads(projectId: string): Promise<UploadRow[]> {
  return db().select().from(uploads).where(eq(uploads.projectId, projectId)).orderBy(uploads.path);
}

/** Store (or replace, same path) one user asset. */
export async function saveUpload(
  projectId: string,
  fileName: string,
  bytes: Buffer,
  declaredType?: string,
): Promise<UploadRow> {
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error(`${fileName}: larger than 25 MB`);
  const p = uploadPathFor(fileName);
  const guessed = contentTypeFor(p);
  const contentType = guessed !== 'application/octet-stream' ? guessed : declaredType || guessed;
  const key = uploadKey(projectId, p);
  await putObject(key, bytes, contentType);
  const [row] = await db()
    .insert(uploads)
    .values({ projectId, path: p, size: bytes.length, contentType, key })
    .onConflictDoUpdate({
      target: [uploads.projectId, uploads.path],
      set: { size: bytes.length, contentType, key, createdAt: new Date() },
    })
    .returning();
  await touchProject(projectId);
  return row;
}

export async function deleteUpload(projectId: string, uploadId: number): Promise<boolean> {
  const [row] = await db()
    .delete(uploads)
    .where(and(eq(uploads.projectId, projectId), eq(uploads.id, uploadId)))
    .returning();
  if (!row) return false;
  await deleteObject(row.key).catch(() => {});
  return true;
}

/** The uploads as deck files (base64), for renders: the project's assets always travel along. */
export async function uploadDeckFiles(projectId: string): Promise<{ path: string; content: string; encoding: 'base64' }[]> {
  const rows = await listUploads(projectId);
  return Promise.all(
    rows.map(async (u) => ({ path: u.path, content: (await getObject(u.key)).toString('base64'), encoding: 'base64' as const })),
  );
}
