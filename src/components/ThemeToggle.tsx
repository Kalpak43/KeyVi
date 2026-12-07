'use client';

import { MoonIcon, SunIcon } from 'lucide-react';
import { usePreference } from '@ui-sdk/react/preferences';
import { Button } from '@/components/ui/button';
import { colorScheme } from '@/lib/color-scheme';

export function ThemeToggle() {
  const { resolved } = usePreference(colorScheme);
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Toggle theme"
      onClick={() => void colorScheme.set(resolved === 'dark' ? 'light' : 'dark')}
    >
      <SunIcon className="hidden dark:block" />
      <MoonIcon className="dark:hidden" />
    </Button>
  );
}
