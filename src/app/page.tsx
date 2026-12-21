import { ConnectGuide } from '@/components/home/ConnectGuide';
import { Hero } from '@/components/home/Hero';
import { VideoFooter } from '@/components/home/VideoFooter';
import { env } from '@/lib/env';

// read PUBLIC_APP_URL at request time, not at build time
export const dynamic = 'force-dynamic';

export default function Home() {
  return (
    <>
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Hero />
        <ConnectGuide url={`${env.publicAppUrl}/api/mcp`} />
      </div>
      <VideoFooter />
    </>
  );
}
