import type { Metadata } from 'next';
import { withBase } from '@/lib/base-path';
import { Geist } from 'next/font/google';
import './globals.css';
import { cn } from '@/lib/utils';
import { Providers } from '@/components/Providers';
import { SiteHeader } from '@/components/SiteHeader';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' });

export const metadata: Metadata = {
  title: 'KeyVi',
  description: 'Describe a video, edit it frame by frame, and keep every version.',
  icons: {
    icon: [
      { url: withBase('/icon-light.svg'), type: 'image/svg+xml', media: '(prefers-color-scheme: light)' },
      { url: withBase('/icon-dark.svg'), type: 'image/svg+xml', media: '(prefers-color-scheme: dark)' }
    ]
  }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={cn('font-sans', geist.variable)}>
      <body className="flex h-dvh min-h-0 flex-col antialiased">
        <Providers>
          <SiteHeader />
          <main className="scroll-fade-y min-h-0 flex-1 overflow-y-auto">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
