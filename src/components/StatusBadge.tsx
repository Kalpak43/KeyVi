const STYLES: Record<string, string> = {
  rendered: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  failed: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
  rendering: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STYLES[status] ?? 'bg-line text-muted'}`}>
      {status}
    </span>
  );
}
