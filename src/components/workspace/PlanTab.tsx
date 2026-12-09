'use client';

import { useEffect, useState } from 'react';
import { getPlanText, type TextResult } from '@/app/projects/[id]/actions';
import type { VersionDTO } from '@/lib/studio/types';
import { errMsg } from '@/hooks/api';
import { fmtSize } from '@/lib/format';
import { Code } from '@/components/Code';
import { Skeleton } from '@/components/ui/skeleton';
import { Empty } from './Empty';
import { useVersionData } from './useVersionData';
import { useWorkspace } from './context';

export function PlanTab({ v }: { v: VersionDTO }) {
  const { projectId } = useWorkspace();
  const { data } = useVersionData(projectId, v.number, v.status);
  const [text, setText] = useState<{ n: number; res: TextResult } | null>(null);
  useEffect(() => {
    let dead = false;
    getPlanText(projectId, v.number)
      .then((res) => !dead && setText({ n: v.number, res }))
      .catch((e: unknown) => !dead && setText({ n: v.number, res: { text: '', truncated: false, error: errMsg(e) } }));
    return () => {
      dead = true;
    };
  }, [projectId, v.number, v.status]);
  const res = text?.n === v.number ? text.res : null;
  if (!res) return <Skeleton className="h-64" />;
  if (res.error) return <Empty>{res.error}</Empty>;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-4 text-sm">
        <span className="font-mono">plan.json</span>
        {data?.plan && (
          <a href={data.plan.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
            raw ({fmtSize(data.plan.size)}) ↗
          </a>
        )}
      </div>
      {res.truncated && <p className="border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground">Showing the first lines only.</p>}
      <div className="scroll-fade-y min-h-0 flex-1 overflow-auto">
        <Code code={res.text} filename="plan.json" />
      </div>
    </div>
  );
}
