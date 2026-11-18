import Link from 'next/link';
import { FilmIcon } from 'lucide-react';
import type { ProjectSummary } from '@/lib/projects';
import { publicUrl } from '@/lib/storage';
import { Card } from '@/components/ui/card';
import { OriginBadge, StatusBadge } from './StatusBadge';
import { timeAgo } from './time';

export function ProjectCard({ p }: { p: ProjectSummary }) {
  return (
    <Link href={`/projects/${p.id}`} className="group block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <Card className="gap-0 overflow-hidden py-0 transition-shadow group-hover:shadow-md">
        <div className="aspect-video w-full overflow-hidden border-b bg-muted">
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
        <div className="space-y-2 p-4">
          <h3 className="line-clamp-2 font-medium leading-snug">{p.title}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <OriginBadge origin={p.origin} />
            {p.latestStatus && <StatusBadge status={p.latestStatus} />}
          </div>
          <p className="text-xs text-muted-foreground">
            {p.versionCount} version{p.versionCount === 1 ? '' : 's'} · updated <span suppressHydrationWarning>{timeAgo(p.updatedAt)}</span>
          </p>
        </div>
      </Card>
    </Link>
  );
}
