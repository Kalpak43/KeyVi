'use client';


interface Node {
  name: string;
  path: string;
  children: Map<string, Node>;
  file: boolean;
}

function build(paths: string[]): Node {
  const root: Node = { name: '', path: '', children: new Map(), file: false };
  for (const p of paths) {
    let cur = root;
    const parts = p.split('/');
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join('/');
      if (!cur.children.has(part)) cur.children.set(part, { name: part, path, children: new Map(), file: i === parts.length - 1 });
      cur = cur.children.get(part)!;
    });
  }
  return root;
}

function List({ node, selected, onSelect }: { node: Node; selected: string; onSelect: (p: string) => void }) {
  const kids = [...node.children.values()].sort((a, b) => Number(a.file) - Number(b.file) || a.name.localeCompare(b.name));
  return (
    <ul>
      {kids.map((k) =>
        k.file ? (
          <li key={k.path}>
            <button
              type="button"
              onClick={() => onSelect(k.path)}
              className={`block w-full truncate px-3 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${selected === k.path ? 'bg-accent font-medium text-accent-foreground shadow-[inset_2px_0_0_var(--primary)]' : ''}`}
            >
              {k.name}
            </button>
          </li>
        ) : (
          <li key={k.path}>
            <div className="px-3 py-1.5 text-sm text-muted-foreground">▾ {k.name}/</div>
            <div className="ml-4 border-l">
              <List node={k} selected={selected} onSelect={onSelect} />
            </div>
          </li>
        ),
      )}
    </ul>
  );
}

export function FileTree({ paths, selected, onSelect }: { paths: string[]; selected: string; onSelect: (p: string) => void }) {
  return <List node={build(paths)} selected={selected} onSelect={onSelect} />;
}
