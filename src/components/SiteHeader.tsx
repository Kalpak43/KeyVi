import Link from 'next/link';
import { ClapperboardIcon } from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeToggle';

export function SiteHeader() {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b bg-background px-4">
      <div className="flex items-center gap-5">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ClapperboardIcon className="size-3.5" />
          </span>
          s2v Studio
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
