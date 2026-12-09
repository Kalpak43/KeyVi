'use client';

import type { BeatMark } from '@/lib/studio/types';
import { cn } from '@/lib/utils';

/** A storyboard frame (with its marked region) as a small chip image. */
export function BeatThumb({ url, region, className }: { url: string; region: BeatMark['region']; className?: string }) {
  return (
    <span className={cn('relative block shrink-0 overflow-hidden border bg-muted', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="size-full object-cover" />
      {region && (
        <span
          className="absolute border-2 border-primary"
          style={{ left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.w * 100}%`, height: `${region.h * 100}%` }}
        />
      )}
    </span>
  );
}
