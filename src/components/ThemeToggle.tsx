'use client';

import { MoonIcon, SunIcon } from 'lucide-react';
import { usePreference } from '@ui-sdk/react/preferences';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { colorScheme } from '@/lib/color-scheme';

/** Light / dark, as a full-height cell at the end of the header (an easy target, flush with the bar). */
export function ThemeToggle() {
  const { resolved } = usePreference(colorScheme);
  const next = resolved === 'dark' ? 'light' : 'dark';
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            aria-label={`Switch to ${next} mode`}
            className="h-full w-12 border-l px-0"
            onClick={() => void colorScheme.set(next)}
          >
            <SunIcon className="hidden dark:block" />
            <MoonIcon className="dark:hidden" />
          </Button>
        }
      />
      <TooltipContent>{`Switch to ${next} mode`}</TooltipContent>
    </Tooltip>
  );
}
