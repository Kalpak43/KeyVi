import Link from 'next/link';
import { FilmIcon } from 'lucide-react';
import type { ProjectSummary } from '@/lib/projects';
import { publicUrl } from '@/lib/storage';
import { OriginBadge, StatusBadge } from './StatusBadge';
import { timeAgo } from './time';

export function ProjectCard({ p }: { p: ProjectSummary }) {
  return (
    <Link
      href={`/projects/${p.id}`}
      className="group relative flex h-full flex-col border-r border-b bg-card text-sm text-card-foreground outline-none transition-[box-shadow,background-color] hover:z-10 hover:bg-accent/30 hover:shadow-lg focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <div className="aspect-video w-full shrink-0 overflow-hidden border-b bg-muted">
        {p.sheetKey ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={publicUrl(p.sheetKey)} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-xs text-muted-foreground">
            <FilmIcon className="size-5" />
            no render yet
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="line-clamp-2 min-h-[2lh] text-base font-medium leading-snug" title={p.title}>{p.title}</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          <OriginBadge origin={p.origin} />
          {p.latestStatus && <StatusBadge status={p.latestStatus} />}
        </div>
        <p className="mt-auto text-xs text-muted-foreground">
          {p.versionCount} version{p.versionCount === 1 ? '' : 's'} · updated <span suppressHydrationWarning>{timeAgo(p.updatedAt)}</span>
        </p>
      </div>
    </Link>
  );
}
