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
  if (!res) return <Skeleton className="m-6 h-64" />;
  if (res.error) return <Empty>{res.error}</Empty>;
  return (
    <div className="h-full space-y-2 overflow-y-auto p-4">
      <div className="flex items-center justify-between text-sm">
        <span className="font-mono">plan.json</span>
        {data?.plan && (
          <a href={data.plan.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
            raw ({fmtSize(data.plan.size)}) ↗
          </a>
        )}
      </div>
      <Code code={res.text} filename="plan.json" />
      {res.truncated && <p className="text-xs text-muted-foreground">Showing the first lines only.</p>}
    </div>
  );
}
