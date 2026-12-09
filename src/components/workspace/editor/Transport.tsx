'use client';

import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon, StepBackIcon, StepForwardIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

function Tip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function Transport({
  playing,
  onToggle,
  onStep,
  onSlide,
}: {
  playing: boolean;
  onToggle: () => void;
  onStep: (d: number) => void;
  onSlide: (dir: -1 | 1) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1 px-2">
      <Tip label="Previous keyframe">
        <Button variant="ghost" size="icon-sm" aria-label="Previous keyframe" onClick={() => onSlide(-1)}>
          <SkipBackIcon />
        </Button>
      </Tip>
      <Tip label="Back 1 frame (←)">
        <Button variant="ghost" size="icon-sm" aria-label="Previous frame" onClick={() => onStep(-1)}>
          <StepBackIcon />
        </Button>
      </Tip>
      <Tip label={playing ? 'Pause (Space)' : 'Play (Space)'}>
        <Button size="icon-sm" aria-label={playing ? 'Pause' : 'Play'} onClick={onToggle}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </Button>
      </Tip>
      <Tip label="Forward 1 frame (→)">
        <Button variant="ghost" size="icon-sm" aria-label="Next frame" onClick={() => onStep(1)}>
          <StepForwardIcon />
        </Button>
      </Tip>
      <Tip label="Next keyframe">
        <Button variant="ghost" size="icon-sm" aria-label="Next keyframe" onClick={() => onSlide(1)}>
          <SkipForwardIcon />
        </Button>
      </Tip>
    </div>
  );
}
