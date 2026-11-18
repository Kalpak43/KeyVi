import { and, desc, eq, max, sql } from 'drizzle-orm';
import { artifacts, files, projects, versions } from '@/db/schema';
import type { ArtifactKind, ArtifactRow, FileRow, Project, Version } from '@/db/schema';
import { db } from './db';
import { env } from './env';
import { newProjectId } from './ids';

export const projectUrl = (id: string) => `${env.publicAppUrl}/projects/${id}`;
export const versionUrl = (id: string, n: number) => `${env.publicAppUrl}/projects/${id}?v=${n}`;

export async function createProject(title: string, origin: 'mcp' | 'studio' = 'mcp'): Promise<Project> {
  const [row] = await db().insert(projects).values({ id: newProjectId(), title, origin }).returning();
  return row;
}

export async function getProject(id: string): Promise<Project | undefined> {
  const [row] = await db().select().from(projects).where(eq(projects.id, id));
  return row;
}

export async function setChatUrl(id: string, chatUrl: string | null): Promise<void> {
  await db().update(projects).set({ chatUrl, updatedAt: new Date() }).where(eq(projects.id, id));
}

export async function setTitle(id: string, title: string): Promise<void> {
  await db().update(projects).set({ title, updatedAt: new Date() }).where(eq(projects.id, id));
}

export async function touchProject(id: string): Promise<void> {
  await db().update(projects).set({ updatedAt: new Date() }).where(eq(projects.id, id));
}

export interface ProjectSummary extends Project {
  versionCount: number;
  latestNumber: number | null;
  latestStatus: Version['status'] | null;
  sheetKey: string | null;
}

/** Projects, newest activity first, with the latest version's status and sheet. */
export async function listProjects(): Promise<ProjectSummary[]> {
  const rows = await db().select().from(projects).orderBy(desc(projects.updatedAt));
  if (rows.length === 0) return [];
  const vs = await db()
    .select({
      projectId: versions.projectId,
      number: versions.number,
      status: versions.status,
      id: versions.id,
    })
    .from(versions)
    .orderBy(desc(versions.number));
  const sheets = await db().select().from(artifacts).where(eq(artifacts.kind, 'sheet'));
  const sheetByVersion = new Map(sheets.map((a) => [a.versionId, a.key]));
  return rows.map((p) => {
    const mine = vs.filter((v) => v.projectId === p.id);
    const latest = mine[0];
    // the newest version that has a sheet, so a failed latest render still shows a thumbnail
    const withSheet = mine.find((v) => sheetByVersion.has(v.id));
    return {
      ...p,
      versionCount: mine.length,
      latestNumber: latest?.number ?? null,
      latestStatus: latest?.status ?? null,
      sheetKey: withSheet ? (sheetByVersion.get(withSheet.id) ?? null) : null,
    };
  });
}

export async function listVersions(projectId: string): Promise<Version[]> {
  return db().select().from(versions).where(eq(versions.projectId, projectId)).orderBy(desc(versions.number));
}

export async function getVersion(projectId: string, number: number): Promise<Version | undefined> {
  const [row] = await db()
    .select()
    .from(versions)
    .where(and(eq(versions.projectId, projectId), eq(versions.number, number)));
  return row;
}

export async function latestVersion(projectId: string, onlyRendered = false): Promise<Version | undefined> {
  const [row] = await db()
    .select()
    .from(versions)
    .where(
      onlyRendered
        ? and(eq(versions.projectId, projectId), eq(versions.status, 'rendered'))
        : eq(versions.projectId, projectId),
    )
    .orderBy(desc(versions.number))
    .limit(1);
  return row;
}

export async function versionFiles(versionId: number): Promise<FileRow[]> {
  return db().select().from(files).where(eq(files.versionId, versionId)).orderBy(files.path);
}

export async function versionArtifacts(versionId: number): Promise<ArtifactRow[]> {
  return db().select().from(artifacts).where(eq(artifacts.versionId, versionId));
}

export async function artifactOf(versionId: number, kind: ArtifactKind): Promise<ArtifactRow | undefined> {
  const [row] = await db()
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.versionId, versionId), eq(artifacts.kind, kind)));
  return row;
}

/**
 * Reserve the next version number for a project. The unique (project_id, number) constraint makes two
 * parallel renders pick different numbers: the loser retries.
 */
export async function reserveVersion(
  projectId: string,
  entry: string,
  note: string | null,
  options: Record<string, unknown> | null,
): Promise<Version> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const [{ m }] = await db()
      .select({ m: max(versions.number) })
      .from(versions)
      .where(eq(versions.projectId, projectId));
    try {
      const [row] = await db()
        .insert(versions)
        .values({ projectId, number: (m ?? 0) + 1, entry, note, options, status: 'rendering' })
        .returning();
      await touchProject(projectId);
      return row;
    } catch (e) {
      if ((e as { code?: string }).code !== '23505') throw e;
    }
  }
  throw new Error('could not reserve a version number');
}

export async function countVersions(projectId: string): Promise<number> {
  const [{ c }] = await db()
    .select({ c: sql<number>`count(*)::int` })
    .from(versions)
    .where(eq(versions.projectId, projectId));
  return c;
}
