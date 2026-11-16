import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChatLink } from '@/components/ChatLink';
import { Code } from '@/components/Code';
import { FileTree } from '@/components/FileTree';
import { StatusBadge } from '@/components/StatusBadge';
import type { ArtifactRow, FileRow, Version } from '@/db/schema';
import { fmtDate, fmtSeconds, fmtSize } from '@/lib/format';
import { isFont, isImage } from '@/lib/files';
import { getProject, listVersions, versionArtifacts, versionFiles } from '@/lib/projects';
import { getObject, publicUrl } from '@/lib/storage';

export const dynamic = 'force-dynamic';

const TABS = ['output', 'source', 'assets', 'plan'] as const;
type Tab = (typeof TABS)[number];
const MAX_LINES = 3000;

type Search = { v?: string; tab?: string; file?: string };

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const project = await getProject(id);
  if (!project) notFound();

  const versions = await listVersions(id);
  const selected: Version | undefined = (sp.v && versions.find((v) => String(v.number) === sp.v)) || versions[0];
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? '') ? (sp.tab as Tab) : 'output';

  const href = (over: Partial<Search> = {}) => {
    const q = new URLSearchParams();
    const v = over.v ?? (selected ? String(selected.number) : undefined);
    if (v) q.set('v', v);
    const t = over.tab ?? tab;
    if (t !== 'output') q.set('tab', t);
    if (over.file) q.set('file', over.file);
    const s = q.toString();
    return `/projects/${id}${s ? `?${s}` : ''}`;
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href="/" className="text-sm text-muted hover:text-accent">
          ← Projects
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{project.title}</h1>
        <p className="text-sm text-muted">
          <span className="font-mono">{project.id}</span> · created {fmtDate(project.createdAt)} · updated {fmtDate(project.updatedAt)}
        </p>
        <ChatLink id={project.id} chatUrl={project.chatUrl} />
      </div>

      {versions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-card p-10 text-center text-muted">
          No versions yet. They appear when Claude renders a deck into this project.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <aside>
            <h2 className="mb-2 text-sm font-medium text-muted">Versions</h2>
            <ul className="flex gap-2 overflow-x-auto pb-1 lg:block lg:space-y-2 lg:overflow-visible">
              {versions.map((v) => (
                <li key={v.id} className="min-w-52 lg:min-w-0">
                  <Link
                    href={href({ v: String(v.number), file: undefined })}
                    className={`block rounded-lg border p-3 text-sm transition ${
                      selected?.id === v.id ? 'border-accent bg-card shadow-sm' : 'border-line bg-card/60 hover:border-accent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">v{v.number}</span>
                      <StatusBadge status={v.status} />
                    </div>
                    {v.note && <p className="mt-1 line-clamp-2 text-muted">{v.note}</p>}
                    <p className="mt-1 text-xs text-muted">{fmtDate(v.createdAt)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </aside>

          {selected && (
            <section className="min-w-0 space-y-4">
              <nav className="flex gap-1 border-b border-line">
                {TABS.map((t) => (
                  <Link
                    key={t}
                    href={href({ tab: t, file: undefined })}
                    className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium capitalize ${
                      tab === t ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink'
                    }`}
                  >
                    {t}
                  </Link>
                ))}
              </nav>
              <VersionTabs projectId={id} version={selected} tab={tab} file={sp.file} href={href} />
            </section>
          )}
        </div>
      )}
    </div>
  );
}

async function VersionTabs({
  projectId,
  version,
  tab,
  file,
  href,
}: {
  projectId: string;
  version: Version;
  tab: Tab;
  file?: string;
  href: (o?: Partial<Search>) => string;
}) {
  const [files, artifacts] = await Promise.all([versionFiles(version.id), versionArtifacts(version.id)]);
  const art = (k: ArtifactRow['kind']) => artifacts.find((a) => a.kind === k);

  if (tab === 'output') return <Output projectId={projectId} version={version} artifacts={artifacts} />;
  if (tab === 'source') return <Source version={version} files={files.filter((f) => f.kind === 'source')} file={file} href={href} />;
  if (tab === 'assets') return <Assets files={files.filter((f) => f.kind === 'asset')} />;
  return <Plan artifact={art('plan')} />;
}

function Output({ version, artifacts }: { projectId: string; version: Version; artifacts: ArtifactRow[] }) {
  const video = artifacts.find((a) => a.kind === 'video');
  const sheet = artifacts.find((a) => a.kind === 'sheet');
  const r = version.result;
  const warnings = version.lint?.diagnostics.filter((d) => d.level === 'warning') ?? [];
  const errors = version.lint?.diagnostics.filter((d) => d.level === 'error') ?? [];
  return (
    <div className="space-y-5">
      {version.status === 'failed' && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <p className="font-semibold">Render failed</p>
          <p className="mt-1 whitespace-pre-wrap">{version.error}</p>
          {errors.length > 0 && <Diagnostics items={errors} />}
          {version.lint?.report && (
            <pre className="mt-3 max-h-64 overflow-auto rounded bg-black/5 p-2 font-mono text-xs dark:bg-black/30">{version.lint.report}</pre>
          )}
        </div>
      )}
      {version.status === 'rendering' && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          Rendering. Reload in a moment.
        </div>
      )}

      {video && (
        <video
          key={video.key}
          src={publicUrl(video.key)}
          controls
          preload="metadata"
          className="w-full rounded-xl border border-line bg-black"
        />
      )}

      {r && (
        <dl className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-card p-4 text-sm sm:grid-cols-4">
          <Stat label="Size" value={`${r.width}×${r.height}`} />
          <Stat label="Frame rate" value={`${r.fps} fps`} />
          <Stat label="Length" value={`${fmtSeconds(r.seconds)} (${r.frames} frames)`} />
          <Stat label="Rendered in" value={fmtSeconds(r.renderSeconds)} />
          <Stat label="File" value={fmtSize(r.size)} />
          <div className="col-span-2 sm:col-span-3">
            <dt className="text-xs text-muted">Verify</dt>
            <dd className="font-mono text-xs">{r.verified}</dd>
            <dd className="mt-1 font-mono text-xs text-muted">{r.versions}</dd>
          </div>
        </dl>
      )}

      {sheet && (
        <div>
          <h3 className="mb-2 text-sm font-medium text-muted">Contact sheet</h3>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={publicUrl(sheet.key)} alt="Contact sheet" className="w-full rounded-xl border border-line" />
        </div>
      )}

      {warnings.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-medium text-muted">Warnings ({warnings.length})</h3>
          <Diagnostics items={warnings} />
        </div>
      )}

      <div>
        <h3 className="mb-2 text-sm font-medium text-muted">Downloads</h3>
        <ul className="flex flex-wrap gap-2 text-sm">
          {artifacts.map((a) => (
            <li key={a.kind}>
              <a href={publicUrl(a.key)} target="_blank" rel="noreferrer" className="inline-block rounded-md border border-line bg-card px-3 py-1.5 hover:border-accent">
                {a.key.split('/').pop()} <span className="text-muted">({fmtSize(a.size)})</span>
              </a>
            </li>
          ))}
          {artifacts.length === 0 && <li className="text-muted">Nothing was produced.</li>}
        </ul>
      </div>
      {version.note && (
        <p className="text-sm text-muted">
          Note: <span className="text-ink">{version.note}</span> · entry <span className="font-mono">{version.entry}</span>
        </p>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

function Diagnostics({ items }: { items: NonNullable<Version['lint']>['diagnostics'] }) {
  return (
    <ul className="mt-2 space-y-1.5">
      {items.map((d, i) => (
        <li key={i} className="rounded-md border border-line bg-card px-3 py-2 text-sm text-ink">
          <span className={`mr-2 rounded px-1.5 py-0.5 font-mono text-xs ${d.level === 'error' ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'}`}>
            {d.code}
          </span>
          {d.slide ? <span className="mr-2 text-xs text-muted">slide {d.slide}</span> : null}
          {d.message}
        </li>
      ))}
    </ul>
  );
}

async function Source({
  version,
  files,
  file,
  href,
}: {
  version: Version;
  files: FileRow[];
  file?: string;
  href: (o?: Partial<Search>) => string;
}) {
  if (files.length === 0) return <Empty>No source files.</Empty>;
  const current = files.find((f) => f.path === file) ?? files.find((f) => f.path === version.entry) ?? files[0];
  let body: string;
  let truncated = false;
  try {
    body = (await getObject(current.key)).toString('utf8');
  } catch {
    body = '(could not load this file from the bucket)';
  }
  const lines = body.split('\n');
  if (lines.length > MAX_LINES) {
    body = lines.slice(0, MAX_LINES).join('\n');
    truncated = true;
  }
  return (
    <div className="grid gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
      <div className="rounded-lg border border-line bg-card p-2 md:self-start">
        <FileTree paths={files.map((f) => f.path)} selected={current.path} href={(p) => href({ tab: 'source', file: p })} />
      </div>
      <div className="min-w-0 space-y-2">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="truncate font-mono">{current.path}</span>
          <a href={publicUrl(current.key)} target="_blank" rel="noreferrer" className="shrink-0 text-accent hover:underline">
            raw ({fmtSize(current.size)}) ↗
          </a>
        </div>
        <Code code={body} filename={current.path} />
        {truncated && <p className="text-xs text-muted">Showing the first {MAX_LINES} lines. Open the raw file for the rest.</p>}
      </div>
    </div>
  );
}

function Assets({ files }: { files: FileRow[] }) {
  if (files.length === 0) return <Empty>No assets in this version.</Empty>;
  const fonts = files.filter((f) => isFont(f.path));
  return (
    <div className="space-y-4">
      {fonts.length > 0 && (
        <style>
          {fonts
            .map((f, i) => `@font-face{font-family:"asset-font-${i}";src:url("${publicUrl(f.key)}");font-display:swap}`)
            .join('\n')}
        </style>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {files.map((f) => {
          const fi = fonts.indexOf(f);
          return (
            <li key={f.path} className="overflow-hidden rounded-xl border border-line bg-card">
              <div className="flex h-36 items-center justify-center overflow-hidden border-b border-line bg-black/5 p-3">
                {isImage(f.path) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={publicUrl(f.key)} alt={f.path} loading="lazy" className="max-h-full max-w-full object-contain" />
                ) : fi >= 0 ? (
                  <div style={{ fontFamily: `"asset-font-${fi}", serif` }} className="text-center">
                    <div className="text-4xl leading-tight">Aa Bb Cc</div>
                    <div className="mt-1 text-sm">The quick brown fox 0123456789</div>
                  </div>
                ) : (
                  <span className="text-sm text-muted">{f.contentType}</span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 p-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-mono" title={f.path}>{f.path}</p>
                  <p className="text-xs text-muted">{f.contentType} · {fmtSize(f.size)}</p>
                </div>
                <a href={publicUrl(f.key)} download={f.path.split('/').pop()} className="shrink-0 rounded-md border border-line px-2.5 py-1 hover:border-accent">
                  Download
                </a>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

async function Plan({ artifact }: { artifact?: ArtifactRow }) {
  if (!artifact) return <Empty>No plan: the deck was not planned (render failed before planning).</Empty>;
  let text: string;
  try {
    text = (await getObject(artifact.key)).toString('utf8');
  } catch {
    return <Empty>Could not load plan.json from the bucket.</Empty>;
  }
  const pretty = text; // planToJson already writes one clip/segment per line
  const lines = pretty.split('\n');
  const cut = lines.length > MAX_LINES;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-mono">plan.json</span>
        <a href={publicUrl(artifact.key)} target="_blank" rel="noreferrer" className="text-accent hover:underline">
          raw ({fmtSize(artifact.size)}) ↗
        </a>
      </div>
      <Code code={cut ? lines.slice(0, MAX_LINES).join('\n') : pretty} filename="plan.json" />
      {cut && <p className="text-xs text-muted">Showing the first {MAX_LINES} lines.</p>}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-line bg-card p-8 text-center text-sm text-muted">{children}</div>;
}
