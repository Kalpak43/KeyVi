import { PlugIcon } from 'lucide-react';

const STAGES = ['Parse', 'Style', 'Layout', 'Paint'];

/** Landing hero: a short pitch, and a looping story of a prompt being typed and turning into a rendered video. */
export function Hero() {
  return (
    <section className="grid items-center gap-14 pt-16 pb-20 sm:pt-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div>
        <h1 className="text-5xl leading-[1.02] font-semibold tracking-tight sm:text-6xl lg:text-7xl">
          Ask Claude
          <br />
          for a video.
          <br />
          <span className="text-primary">Get the MP4.</span>
        </h1>
        <p className="mt-6 max-w-md text-lg text-muted-foreground">Storyboarded, animated and rendered in 1080p, right from your chat.</p>
        <a href="#connect" className="btn-primary mt-9 inline-flex h-11 items-center gap-2 border px-5 text-sm font-medium">
          <PlugIcon className="size-4" />
          Connect to Claude
        </a>
      </div>

      <HeroVisual />
    </section>
  );
}

function HeroVisual() {
  return (
    <div className="relative pt-12 pb-6 pl-4 sm:pl-10" aria-hidden="true">
      <div className="kv-glow pointer-events-none absolute inset-0 -z-10" />

      {/* the "video" */}
      <div className="relative aspect-video overflow-hidden border border-neutral-800 bg-[#0f1115] shadow-[0_30px_70px_-25px_var(--sh-3)]">
        <div className="absolute top-[14%] left-[8%] text-[clamp(14px,2.3vw,26px)] font-semibold tracking-tight text-white">
          How a browser paints a page
        </div>
        <div className="kv-hero-underline absolute top-[27%] left-[8%] h-[3px] w-[18%] bg-[#fcc724]" />
        <div className="absolute inset-x-[8%] top-[42%] grid grid-cols-4 gap-[3%]">
          {STAGES.map((s) => (
            <div
              key={s}
              className="kv-hero-stage flex aspect-[4/3] items-center justify-center text-[clamp(9px,1.4vw,15px)] font-semibold"
            >
              {s}
            </div>
          ))}
        </div>
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/70 to-transparent px-4 pt-8 pb-3 font-mono text-[10px] text-white/60">
          <span>1080p</span>
          <div className="relative h-[3px] flex-1 bg-white/15">
            <div className="kv-hero-progress absolute inset-y-0 left-0 bg-[#fcc724]" />
          </div>
          <span>0:24</span>
        </div>
      </div>

      {/* the prompt, typed */}
      <div className="absolute top-0 left-0 flex max-w-[92%] items-center gap-2 border bg-card px-3.5 py-2.5 text-sm shadow-[0_12px_30px_-12px_var(--sh-3)]">
        <span className="shrink-0 text-muted-foreground">You</span>
        <span className="kv-hero-type overflow-hidden font-mono text-[11px] whitespace-nowrap sm:text-[13px]">explain how a browser paints a page</span>
        <span className="kv-hero-caret h-4 w-px shrink-0 bg-foreground" />
      </div>

      {/* the result */}
      <div className="kv-hero-done absolute right-3 bottom-0 flex items-center gap-2 border bg-card px-3 py-2 text-xs font-medium shadow-[0_12px_30px_-12px_var(--sh-3)]">
        <span className="size-2 bg-emerald-500" />
        video.mp4 ready
      </div>
    </div>
  );
}
