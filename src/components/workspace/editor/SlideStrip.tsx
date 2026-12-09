'use client';

import type { Timeline } from '@/lib/studio/types';
import { timecode } from '@/components/time';
import { cn } from '@/lib/utils';

export function SlideStrip({ tl, current, onSeek }: { tl: Timeline; current: number | null; onSeek: (f: number) => void }) {
  return (
    <ul className="scroll-fade-x flex overflow-x-auto">
      {tl.slides.map((s) => (
        <li key={s.slide} className="shrink-0 border-r">
          <button
            type="button"
            onClick={() => onSeek(s.holdStart)}
            aria-current={current === s.slide}
            className={cn(
              'block w-36 overflow-hidden text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              current === s.slide && 'bg-accent shadow-[inset_0_-2px_0_var(--primary)]',
            )}
          >
            <div className="relative bg-muted" style={{ aspectRatio: `${tl.width} / ${tl.height}` }}>
              <div className="absolute inset-0 animate-pulse bg-muted-foreground/10" />
              {s.thumbUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={s.thumbUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              )}
            </div>
            <div className="flex items-center justify-between border-t px-3 py-1.5 text-xs">
              <span className="font-medium">Keyframe {s.slide}</span>
              <span className="text-muted-foreground">{timecode(s.holdStart, tl.fps).replace(/^00:/, '')}</span>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}
