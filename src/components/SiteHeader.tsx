import Link from 'next/link';
import { KeyViMark } from '@/components/KeyViMark';
import { ThemeToggle } from '@/components/ThemeToggle';

export function SiteHeader() {
  return (
    <header className="flex h-12 shrink-0 items-stretch justify-between border-b bg-background pl-4">
      <div className="flex items-center gap-5">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <KeyViMark className="size-6 shadow-xs" />
          KeyVi
        </Link>
        <nav className="flex items-center gap-4 text-sm text-muted-foreground">
          <Link href="/#projects" className="transition-colors hover:text-foreground">
            Projects
          </Link>
        </nav>
      </div>
      <ThemeToggle />
    </header>
  );
}
