'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { KeyViMark } from '@/components/KeyViMark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { cn } from '@/lib/utils';

export function SiteHeader() {
  // the landing page is a centred column, so its header lines up with it (with the same scrollbar gutter as the page
  // below); the project editor uses the full width
  const landing = usePathname() === '/';
  return (
    <header className={cn('h-12 shrink-0 border-b bg-background', landing && 'overflow-y-hidden [scrollbar-gutter:stable]')}>
      <div className={cn('flex h-full items-stretch justify-between', landing ? 'mx-auto max-w-6xl px-4 sm:px-6' : 'pl-4')}>
        <div className="flex items-center gap-5">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <KeyViMark className="size-6 shadow-xs" />
            KeyVi
          </Link>
          <nav className="flex items-center gap-4 text-sm text-muted-foreground">
            <Link href="/#connect" className="transition-colors hover:text-foreground">
              Connect
            </Link>
          </nav>
        </div>
        <div className={cn('flex', landing && '-mr-2.5')}>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
