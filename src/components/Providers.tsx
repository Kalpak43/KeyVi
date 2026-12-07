'use client';

import { Preferences } from '@ui-sdk/react/preferences';
import { Toaster } from '@/components/ui/toast';
import { colorScheme } from '@/lib/color-scheme';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <Preferences preferences={[colorScheme]} className="contents">
      {children}
      <Toaster />
    </Preferences>
  );
}
