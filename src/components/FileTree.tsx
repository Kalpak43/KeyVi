import Link from 'next/link';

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

function List({ node, selected, href }: { node: Node; selected: string; href: (p: string) => string }) {
  const kids = [...node.children.values()].sort((a, b) => Number(a.file) - Number(b.file) || a.name.localeCompare(b.name));
  return (
    <ul className="space-y-0.5">
      {kids.map((k) =>
        k.file ? (
          <li key={k.path}>
            <Link
              href={href(k.path)}
              className={`block truncate rounded px-2 py-1 text-sm hover:bg-line ${selected === k.path ? 'bg-accent/10 font-medium text-accent' : ''}`}
            >
              {k.name}
            </Link>
          </li>
        ) : (
          <li key={k.path}>
            <div className="px-2 py-1 text-sm text-muted">▾ {k.name}/</div>
            <div className="ml-3 border-l border-line pl-1">
              <List node={k} selected={selected} href={href} />
            </div>
          </li>
        ),
      )}
    </ul>
  );
}

export function FileTree({ paths, selected, href }: { paths: string[]; selected: string; href: (p: string) => string }) {
  return <List node={build(paths)} selected={selected} href={href} />;
}
