'use client';

import { AlertCircleIcon, AlertTriangleIcon, Loader2Icon } from 'lucide-react';
import type { Diagnostic } from '@/db/schema';
import type { VersionDTO } from '@/lib/studio/types';
import { fmtSeconds, fmtSize } from '@/lib/format';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useVersionData } from './useVersionData';
import { useTimeline } from './editor/EditorTab';
import { VideoPlayer } from './VideoPlayer';
import { useWorkspace } from './context';

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-sm font-medium">{value}</dd>
    </div>
  );
}

function DiagnosticList({ items, title }: { items: Diagnostic[]; title: string }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="border-b bg-muted/40 px-4 py-2 text-sm font-medium">
        {title} <span className="text-muted-foreground">({items.length})</span>
      </h3>
      <ul>
        {items.map((d, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-2 border-b px-4 py-2 text-sm">
            <Badge variant={d.level === 'error' ? 'destructive' : 'secondary'} className="font-mono">
              {d.code}
            </Badge>
            {d.slide ? <span className="text-xs text-muted-foreground">keyframe {d.slide}</span> : null}
            <span className="min-w-0 break-words">{d.message}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PreviewTab({ v }: { v: VersionDTO }) {
  const { projectId } = useWorkspace();
  const { data } = useVersionData(projectId, v.number, v.status);
  const r = v.result;
  const { tl } = useTimeline(projectId, v.number, v.status === 'rendered' && !!v.videoUrl);
  const errors = data?.diagnostics.filter((d) => d.level === 'error') ?? [];
  const warnings = data?.diagnostics.filter((d) => d.level === 'warning') ?? [];
  return (
    <div className="h-full overflow-y-auto">
      <div>
        {v.status === 'failed' && (
          <Alert variant="destructive" className="border-0 border-b px-4 py-3">
            <AlertCircleIcon />
            <AlertTitle>Render failed</AlertTitle>
            <AlertDescription>
              <p className="whitespace-pre-wrap">{v.error ?? 'No error message.'}</p>
            </AlertDescription>
          </Alert>
        )}
        {v.status === 'rendering' && (
          <Alert className="border-0 border-b px-4 py-3">
            <Loader2Icon className="animate-spin" />
            <AlertTitle>Rendering…</AlertTitle>
            <AlertDescription>This page updates by itself when the render finishes.</AlertDescription>
          </Alert>
        )}

        {v.videoUrl ? (
          <VideoPlayer
            key={v.videoUrl}
            src={v.videoUrl}
            fps={r?.fps ?? 30}
            frames={r?.frames ?? 1}
            width={r?.width ?? 1920}
            height={r?.height ?? 1080}
            downloadName={`v${v.number}.mp4`}
            timeline={tl}
          />
        ) : v.status === 'rendered' ? (
          <p className="border-b px-4 py-3 text-sm text-muted-foreground">No video file for this version.</p>
        ) : null}

        {v.note && <p className="border-b px-4 py-3 text-sm text-muted-foreground">{v.note}</p>}

        {r && (
          <dl className="grid grid-cols-2 border-b bg-card *:border-r *:px-4 *:py-3 sm:grid-cols-5">
            <Stat label="Size" value={`${r.width}×${r.height}`} />
            <Stat label="Frame rate" value={`${r.fps} fps`} />
            <Stat label="Frames" value={String(r.frames)} />
            <Stat label="Length" value={fmtSeconds(r.seconds)} />
            <Stat label="File" value={fmtSize(r.size)} />
          </dl>
        )}

        {!data && (v.errors > 0 || v.warnings > 0) && <Skeleton className="h-16 w-full border-b" />}
        {data && (
          <>
            <DiagnosticList items={errors} title="Errors" />
            <DiagnosticList items={warnings} title="Warnings" />
            {v.status === 'failed' && data.report && (
              <pre className="max-h-64 overflow-auto border-b bg-muted/50 px-4 py-3 font-mono text-xs">{data.report}</pre>
            )}
          </>
        )}
        {v.warnings > 0 && !data && (
          <p className="flex items-center gap-1.5 border-b px-4 py-3 text-sm text-muted-foreground">
            <AlertTriangleIcon className="size-4" /> {v.warnings} warning{v.warnings === 1 ? '' : 's'}
          </p>
        )}
      </div>
    </div>
  );
}
