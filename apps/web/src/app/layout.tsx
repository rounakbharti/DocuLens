import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { description, siteName, slogan } from '@/lib/site';
import { applyTheme } from '@/lib/theme';
import { geist, newsreader } from './fonts';
import './globals.css';

const title = `${siteName} — ${slogan}`;

export const metadata: Metadata = {
  metadataBase: new URL(process.env.WEB_ORIGIN ?? 'http://localhost:3000'),
  title: { default: title, template: `%s · ${siteName}` },
  description,
  openGraph: { title, description, siteName, type: 'website' },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#14141e' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The script changes the theme before React gets to see the page.
    <html lang="en" className={`${geist.variable} ${newsreader.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: applyTheme }} />
      </head>
      <body className="bg-canvas font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
