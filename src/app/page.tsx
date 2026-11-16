import { ProjectCard } from '@/components/ProjectCard';
import { listProjects } from '@/lib/projects';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const projects = await listProjects();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
        <p className="mt-1 text-sm text-muted">One project per chat. Open one to see every version: sources, assets and outputs.</p>
      </div>
      {projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-card p-10 text-center text-muted">
          <p className="font-medium text-ink">No projects yet</p>
          <p className="mt-2 text-sm">
            Connect Claude to <code className="rounded bg-line px-1.5 py-0.5">/api/mcp</code> and ask for a video. Its project shows up here.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <ProjectCard key={p.id} p={p} />
          ))}
        </div>
      )}
    </div>
  );
}
