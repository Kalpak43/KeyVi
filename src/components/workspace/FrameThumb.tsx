import { withBase } from '@/lib/base-path';
import type { Annotation } from '@/lib/studio/types';
import { cn } from '@/lib/utils';

/** A small crop of a frame (the whole frame, or the region), from the frame route. */
export function FrameThumb({
  projectId,
  version,
  frame,
  region,
  className,
}: {
  projectId: string;
  version: number;
  frame: number;
  region: Annotation['region'];
  className?: string;
}) {
  const url = withBase(`/api/projects/${projectId}/versions/${version}/frame/${frame}?w=480`);
  const style: React.CSSProperties = region
    ? {
        backgroundImage: `url(${url})`,
        backgroundSize: `${100 / Math.max(region.w, 0.02)}% ${100 / Math.max(region.h, 0.02)}%`,
        backgroundPosition: `${region.w >= 1 ? 0 : (region.x / (1 - region.w)) * 100}% ${region.h >= 1 ? 0 : (region.y / (1 - region.h)) * 100}%`,
      }
    : { backgroundImage: `url(${url})`, backgroundSize: 'cover', backgroundPosition: 'center' };
  return <span className={cn('inline-block shrink-0 rounded bg-muted bg-no-repeat', className)} style={style} />;
}
