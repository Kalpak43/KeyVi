export function Empty({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 border-b px-4 py-10 text-center text-sm text-muted-foreground">
      {icon}
      <div>{children}</div>
    </div>
  );
}
