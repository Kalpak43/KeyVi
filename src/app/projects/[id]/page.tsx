import { notFound } from 'next/navigation';
import { Workspace } from '@/components/workspace/Workspace';
import { getProject } from '@/lib/projects';

export const dynamic = 'force-dynamic';

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string; tab?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const project = await getProject(id);
  if (!project) notFound();
  const v = Number(sp.v);
  return <Workspace projectId={id} initialVersion={Number.isInteger(v) && v > 0 ? v : null} initialTab={sp.tab ?? null} />;
}
