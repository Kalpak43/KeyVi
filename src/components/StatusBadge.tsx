import { CheckCircle2Icon, Loader2Icon, XCircleIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const STYLES: Record<string, string> = {
  rendered: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  failed: 'bg-destructive/10 text-destructive',
  rendering: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const Icon = status === 'rendered' ? CheckCircle2Icon : status === 'failed' ? XCircleIcon : status === 'rendering' ? Loader2Icon : null;
  return (
    <Badge variant="secondary" className={cn(STYLES[status], className)}>
      {Icon && <Icon className={status === 'rendering' ? 'animate-spin' : undefined} />}
      {status}
    </Badge>
  );
}

export function OriginBadge({ origin }: { origin: string }) {
  return <Badge variant="outline">{origin === 'studio' ? 'Studio' : 'MCP'}</Badge>;
}
