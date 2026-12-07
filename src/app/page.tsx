import { FilmIcon } from 'lucide-react';
import { HomeComposer } from '@/components/home/HomeComposer';
import { ProjectCard } from '@/components/ProjectCard';
import { listProjects } from '@/lib/projects';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const projects = await listProjects();
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <section className="mx-auto max-w-2xl pt-14 pb-12 text-center sm:pt-20">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">What video shall we make?</h1>
        <p className="mt-3 mb-7 text-muted-foreground">
          Describe it, attach your assets, and edit the result frame by frame. Every render is kept as a version.
        </p>
        <div className="text-left">
          <HomeComposer />
        </div>
      </section>

      <section id="projects" className="scroll-mt-4 space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">Projects</h2>
        {projects.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-12 text-center text-muted-foreground">
            <FilmIcon className="size-6" />
            <p className="font-medium text-foreground">No projects yet</p>
            <p className="max-w-md text-sm">
              Describe a video above, or connect a Claude chat to <code className="rounded bg-muted px-1.5 py-0.5">/api/mcp</code>.
              Projects from either show up here.
            </p>
          </div>
        ) : (
          <div className="grid border-t border-l sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => (
              <ProjectCard key={p.id} p={p} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
