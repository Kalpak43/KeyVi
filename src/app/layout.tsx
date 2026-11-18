import type { Metadata } from 'next';
import { Geist } from 'next/font/google';
import './globals.css';
import { cn } from '@/lib/utils';
import { Providers } from '@/components/Providers';
import { SiteHeader } from '@/components/SiteHeader';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' });

export const metadata: Metadata = {
  title: 's2v Studio',
  description: 'Describe a video, edit it frame by frame, and keep every version.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={cn('font-sans', geist.variable)}>
      <body className="flex h-dvh min-h-0 flex-col antialiased">
        <Providers>
          <SiteHeader />
          <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
