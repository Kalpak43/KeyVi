'use client';

import { useRef, useState } from 'react';
import { ImageIcon, Loader2Icon, Trash2Icon, UploadIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { VersionDTO } from '@/lib/studio/types';
import { api, errMsg } from '@/hooks/api';
import { fmtSize } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useFileDrop } from '@/components/FileChips';
import { cn } from '@/lib/utils';
import { Empty } from './Empty';
import { useVersionData } from './useVersionData';
import { useWorkspace } from './context';

const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
const FONT = /\.(woff2?|ttf|otf)$/i;

interface Item {
  key: string;
  path: string;
  url: string;
  size: number;
  contentType: string;
  onDelete?: () => void;
}

function Tile({ item, fontIndex }: { item: Item; fontIndex: number }) {
  return (
    <li className="overflow-hidden rounded-xl border bg-card">
      <div className="flex h-32 items-center justify-center overflow-hidden border-b bg-muted/50 p-3">
        {IMAGE.test(item.path) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.url} alt={item.path} loading="lazy" className="max-h-full max-w-full object-contain" />
        ) : fontIndex >= 0 ? (
          <div style={{ fontFamily: `"asset-font-${fontIndex}", serif` }} className="text-center">
            <div className="text-3xl leading-tight">Aa Bb Cc</div>
            <div className="mt-1 text-xs">The quick brown fox 0123456789</div>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">{item.contentType}</span>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 p-3 text-sm">
        <div className="min-w-0">
          <p className="truncate font-mono text-xs" title={item.path}>
            {item.path}
          </p>
          <p className="text-xs text-muted-foreground">{fmtSize(item.size)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <a href={item.url} download={item.path.split('/').pop()} target="_blank" rel="noreferrer" className="rounded px-2 py-1 text-xs hover:bg-muted">
            Download
          </a>
          {item.onDelete && (
            <Button variant="ghost" size="icon-xs" aria-label={`Delete ${item.path}`} onClick={item.onDelete}>
              <Trash2Icon />
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

export function AssetsTab({ v }: { v: VersionDTO }) {
  const { projectId, state, refresh } = useWorkspace();
  const { data, loading } = useVersionData(projectId, v.number, v.status);
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function upload(files: File[]) {
    if (files.length === 0) return;
    setUploading(true);
    try {
      await api.upload(projectId, files);
      await refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setUploading(false);
    }
  }
  const drop = useFileDrop((f) => void upload(f));

  const uploads: Item[] = state.uploads.map((u) => ({
    key: `u${u.id}`,
    path: u.path,
    url: u.url,
    size: u.size,
    contentType: u.contentType,
    onDelete: () =>
      void api
        .deleteUpload(projectId, u.id)
        .then(refresh)
        .catch((e: unknown) => toast.error(errMsg(e))),
  }));
  const versionAssets: Item[] = (data?.files ?? [])
    .filter((f) => f.kind === 'asset')
    .map((f) => ({ key: `v${f.path}`, path: f.path, url: f.url, size: f.size, contentType: f.contentType }));
  const fonts = [...uploads, ...versionAssets].filter((i) => FONT.test(i.path));

  const grid = (items: Item[]) => (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((i) => (
        <Tile key={i.key} item={i} fontIndex={fonts.indexOf(i)} />
      ))}
    </ul>
  );

  return (
    <div {...drop.props} className={cn('h-full overflow-y-auto', drop.over && 'bg-primary/5')}>
      {fonts.length > 0 && (
        <style>{fonts.map((f, i) => `@font-face{font-family:"asset-font-${i}";src:url("${f.url}");font-display:swap}`).join('\n')}</style>
      )}
      <div className="mx-auto max-w-5xl space-y-8 p-6">
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Your uploads</h3>
              <p className="text-xs text-muted-foreground">Shared by every version of this project. Drop files anywhere here.</p>
            </div>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                void upload(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
            <Button size="sm" variant="outline" onClick={() => input.current?.click()} disabled={uploading}>
              {uploading ? <Loader2Icon className="animate-spin" /> : <UploadIcon />} Upload
            </Button>
          </div>
          {uploads.length === 0 ? (
            <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No uploads yet.</div>
          ) : (
            grid(uploads)
          )}
        </section>
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">In v{v.number}</h3>
          {loading ? (
            <Skeleton className="h-40" />
          ) : versionAssets.length === 0 ? (
            <Empty icon={<ImageIcon className="size-6" />}>No assets in this version.</Empty>
          ) : (
            grid(versionAssets)
          )}
        </section>
      </div>
    </div>
  );
}
