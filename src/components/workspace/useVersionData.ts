'use client';

import { useEffect, useState } from 'react';
import { getVersionData, type VersionData } from '@/app/projects/[id]/actions';
import { errMsg } from '@/hooks/api';

type Entry = { key: string; data: VersionData | null; error: string | null };

/** Files, diagnostics and the plan link of a version, through a server action. Refetched when the status changes. */
export function useVersionData(projectId: string, number: number, status: string) {
  const key = `${projectId}:${number}:${status}`;
  const [entry, setEntry] = useState<Entry | null>(null);
  useEffect(() => {
    let dead = false;
    getVersionData(projectId, number)
      .then((data) => !dead && setEntry({ key, data, error: data ? null : 'Version not found.' }))
      .catch((e: unknown) => !dead && setEntry({ key, data: null, error: errMsg(e) }));
    return () => {
      dead = true;
    };
  }, [projectId, number, key]);
  const fresh = entry?.key === key;
  return {
    data: entry?.data ?? null,
    error: fresh ? entry.error : null,
    loading: !fresh,
  };
}
