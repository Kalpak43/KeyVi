'use client';

import { useRef, useState } from 'react';
import { PencilLineIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { clamp, HANDLES, MIN_SIZE, moveRegion, rectFrom, resizeRegion, type Handle, type Region } from './geometry';

type Drag =
  | { kind: 'new'; origin: { x: number; y: number } }
  | { kind: 'move'; start: { x: number; y: number }; orig: Region }
  | { kind: 'resize'; handle: Handle; orig: Region };

const HANDLE_POS: Record<Handle, string> = {
  nw: 'left-0 top-0 cursor-nwse-resize',
  n: 'left-1/2 top-0 cursor-ns-resize',
  ne: 'left-full top-0 cursor-nesw-resize',
  e: 'left-full top-1/2 cursor-ew-resize',
  se: 'left-full top-full cursor-nwse-resize',
  s: 'left-1/2 top-full cursor-ns-resize',
  sw: 'left-0 top-full cursor-nesw-resize',
  w: 'left-0 top-1/2 cursor-ew-resize',
};

const pct = (r: Region): React.CSSProperties => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

export interface Marked {
  n: number;
  region: Region | null;
}

export function SelectionOverlay({
  mode,
  sel,
  onSel,
  onAdd,
  marked,
  highlight,
}: {
  mode: 'frame' | 'region';
  sel: Region | null;
  onSel: (r: Region | null) => void;
  onAdd: (region: Region | null) => void;
  /** Annotations already attached to this frame. */
  marked: Marked[];
  /** A region being pointed out from the conversation. */
  highlight: Region | null | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState(false);

  const norm = (e: React.PointerEvent) => {
    const b = root.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - b.left) / b.width), y: clamp((e.clientY - b.top) / b.height) };
  };

  function onPointerDown(e: React.PointerEvent) {
    if (mode !== 'region' || e.button !== 0) return;
    const t = e.target as HTMLElement;
    const p = norm(e);
    const handle = t.dataset.handle as Handle | undefined;
    if (handle && sel) drag.current = { kind: 'resize', handle, orig: sel };
    else if (t.dataset.selBody && sel) drag.current = { kind: 'move', start: p, orig: sel };
    else {
      drag.current = { kind: 'new', origin: p };
      onSel(null);
    }
    root.current!.setPointerCapture(e.pointerId);
    setDragging(true);
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = norm(e);
    if (d.kind === 'new') onSel(rectFrom(d.origin, p));
    else if (d.kind === 'move') onSel(moveRegion(d.orig, p.x - d.start.x, p.y - d.start.y));
    else onSel(resizeRegion(d.orig, d.handle, p));
  }

  function onPointerUp(e: React.PointerEvent) {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    root.current?.releasePointerCapture(e.pointerId);
    if (sel && (sel.w < MIN_SIZE || sel.h < MIN_SIZE)) onSel(null);
  }

  // Where the floating "add" button goes: under the selection, or above / inside it near the bottom.
  const addStyle = (r: Region): React.CSSProperties => {
    const below = r.y + r.h < 0.86;
    const above = r.y > 0.14;
    const left = `${clamp(r.x + r.w / 2, 0.12, 0.88) * 100}%`;
    if (below) return { left, top: `calc(${(r.y + r.h) * 100}% + 8px)` };
    if (above) return { left, bottom: `calc(${(1 - r.y) * 100}% + 8px)` };
    return { left, bottom: '8px' };
  };

  return (
    <div
      ref={root}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className={cn('absolute inset-0 touch-none select-none', mode === 'region' && 'cursor-crosshair')}
    >
      {marked.map((m) =>
        m.region ? (
          <div key={m.n} className="pointer-events-none absolute border-2 border-primary bg-primary/10" style={pct(m.region)}>
            <span className="absolute -top-2.5 -left-2.5 flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
              {m.n}
            </span>
          </div>
        ) : (
          <div key={m.n} className="pointer-events-none absolute inset-0 border-2 border-dashed border-primary/70">
            <span className="absolute top-1.5 left-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
              {m.n}
            </span>
          </div>
        ),
      )}

      {highlight !== undefined && (
        <div
          className="pointer-events-none absolute border-2 border-dashed border-foreground/70 bg-foreground/10"
          style={highlight ? pct(highlight) : { inset: 0 }}
        />
      )}

      {mode === 'region' && sel && (
        <>
          <div
            data-sel-body="1"
            className="absolute cursor-move border-2 border-white bg-white/10 shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_0_0_9999px_rgba(0,0,0,0.35)]"
            style={pct(sel)}
          >
            <div className="pointer-events-none absolute inset-0 border border-dashed border-black/50" />
            <button
              type="button"
              aria-label="Clear selection"
              title="Clear selection (Esc)"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onSel(null)}
              className={cn(
                'absolute z-20 flex size-5 cursor-pointer items-center justify-center rounded-full border border-black/40 bg-white text-black shadow hover:bg-neutral-200',
                sel.x + sel.w > 0.95 ? 'right-1' : '-right-2.5',
                sel.y < 0.06 ? 'top-1' : '-top-2.5',
              )}
            >
              <XIcon className="size-3" />
            </button>
            <div className="pointer-events-none absolute inset-0">
              {HANDLES.map((h) => (
                <span
                  key={h}
                  data-handle={h}
                  className={cn(
                    'pointer-events-auto absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-black/60 bg-white',
                    HANDLE_POS[h],
                  )}
                />
              ))}
            </div>
          </div>
          {sel.w >= MIN_SIZE && sel.h >= MIN_SIZE && !dragging && (
            <div
              className="absolute z-10 -translate-x-1/2"
              style={addStyle(sel)}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <Button size="sm" onClick={() => onAdd(sel)} className="shadow-lg">
                <PencilLineIcon /> Revise
              </Button>
            </div>
          )}
        </>
      )}

      {mode === 'frame' && (
        <div className="absolute top-3 right-3 z-10" onPointerDown={(e) => e.stopPropagation()}>
          <Button size="sm" onClick={() => onAdd(null)} className="shadow-lg">
            <PencilLineIcon /> Revise frame
          </Button>
        </div>
      )}
    </div>
  );
}
