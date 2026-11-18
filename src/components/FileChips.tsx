'use client';

import { useEffect, useState } from 'react';
import { FileIcon, XIcon } from 'lucide-react';
import { fmtSize } from '@/lib/format';

function Thumb({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  // read as a data URL (no object URL to revoke, so React strict mode cannot leave a dead one)
  useEffect(() => {
    if (!file.type.startsWith('image/')) return;
    let live = true;
    const r = new FileReader();
    r.onload = () => live && setUrl(String(r.result));
    r.readAsDataURL(file);
    return () => {
      live = false;
    };
  }, [file]);
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="size-8 shrink-0 rounded object-cover" />
  ) : (
    <span className="flex size-8 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
      <FileIcon className="size-4" />
    </span>
  );
}

export function FileChips({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="flex max-w-56 items-center gap-2 rounded-lg border bg-muted/40 py-1 pr-1 pl-1">
          <Thumb file={f} />
          <span className="min-w-0 text-xs leading-tight">
            <span className="block truncate font-medium">{f.name}</span>
            <span className="text-muted-foreground">{fmtSize(f.size)}</span>
          </span>
          <button
            type="button"
            aria-label={`Remove ${f.name}`}
            onClick={() => onRemove(i)}
            className="rounded p-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <XIcon className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Drag and drop handlers for an element; `over` is true while files are dragged above it. */
export function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const has = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  return {
    over,
    props: {
      onDragOver: (e: React.DragEvent) => {
        if (!has(e)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: React.DragEvent) => {
        if (!has(e)) return;
        e.preventDefault();
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files));
      },
    },
  };
}
