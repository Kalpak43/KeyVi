import Link from 'next/link';
import type { ProjectSummary } from '@/lib/projects';
import { fmtDate } from '@/lib/format';
import { publicUrl } from '@/lib/storage';
import { StatusBadge } from './StatusBadge';

export function ProjectCard({ p }: { p: ProjectSummary }) {
  return (
    <Link
      href={`/projects/${p.id}`}
      className="group block overflow-hidden rounded-xl border border-line bg-card transition hover:border-accent hover:shadow-md"
    >
      <div className="aspect-video w-full overflow-hidden border-b border-line bg-black/5">
        {p.sheetKey ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={publicUrl(p.sheetKey)} alt={`Contact sheet of ${p.title}`} loading="lazy" className="h-full w-full object-cover object-top" />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted">no render yet</div>
        )}
      </div>
      <div className="space-y-1.5 p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="font-semibold leading-snug group-hover:text-accent">{p.title}</h2>
          {p.latestStatus && <StatusBadge status={p.latestStatus} />}
        </div>
        <p className="text-sm text-muted">
          {p.versionCount} version{p.versionCount === 1 ? '' : 's'}
          {p.latestNumber ? ` · latest v${p.latestNumber}` : ''}
        </p>
        <p className="text-xs text-muted">
          created {fmtDate(p.createdAt)} · updated {fmtDate(p.updatedAt)}
        </p>
      </div>
    </Link>
  );
}
