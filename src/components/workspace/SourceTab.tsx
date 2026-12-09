'use client';

import { useEffect, useState } from 'react';
import { FileCodeIcon } from 'lucide-react';
import { getSourceText, type TextResult } from '@/app/projects/[id]/actions';
import type { VersionDTO } from '@/lib/studio/types';
import { errMsg } from '@/hooks/api';
import { fmtSize } from '@/lib/format';
import { Code } from '@/components/Code';
import { FileTree } from '@/components/FileTree';
import { Skeleton } from '@/components/ui/skeleton';
import { Empty } from './Empty';
import { useVersionData } from './useVersionData';
import { useWorkspace } from './context';

export function SourceTab({ v }: { v: VersionDTO }) {
  const { projectId } = useWorkspace();
  const { data, loading, error } = useVersionData(projectId, v.number, v.status);
  const files = data?.files.filter((f) => f.kind === 'source') ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const current = files.find((f) => f.path === picked) ?? files.find((f) => f.path === v.entry) ?? files[0];
  const [text, setText] = useState<{ key: string; res: TextResult } | null>(null);
  const key = current ? `${v.number}:${current.path}` : '';

  useEffect(() => {
    if (!current) return;
    let dead = false;
    getSourceText(projectId, v.number, current.path)
      .then((res) => !dead && setText({ key, res }))
      .catch((e: unknown) => !dead && setText({ key, res: { text: '', truncated: false, error: errMsg(e) } }));
    return () => {
      dead = true;
    };
  }, [projectId, v.number, current, key]);

  if (loading) return <Skeleton className="h-64" />;
  if (error) return <Empty>{error}</Empty>;
  if (files.length === 0) return <Empty icon={<FileCodeIcon className="size-6" />}>No source files in this version.</Empty>;
  const res = text?.key === key ? text.res : null;
  return (
    <div className="grid h-full grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-1">
      <div className="scroll-fade-y max-h-40 overflow-y-auto border-b md:max-h-none md:border-r md:border-b-0">
        <FileTree paths={files.map((f) => f.path)} selected={current.path} onSelect={setPicked} />
      </div>
      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-4 text-sm">
          <span className="truncate font-mono">{current.path}</span>
          <a href={current.url} target="_blank" rel="noreferrer" className="shrink-0 text-primary hover:underline">
            raw ({fmtSize(current.size)}) ↗
          </a>
        </div>
        <div className="scroll-fade-y min-h-0 flex-1 overflow-auto">
          {!res ? (
            <Skeleton className="h-64" />
          ) : res.error ? (
            <p className="px-4 py-3 text-sm text-destructive">{res.error}</p>
          ) : (
            <>
              {res.truncated && <p className="border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground">Showing the first lines only. Open the raw file for the rest.</p>}
              <Code code={res.text} filename={current.path} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
