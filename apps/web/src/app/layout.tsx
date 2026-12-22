import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { description, siteName, slogan } from '@/lib/site';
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
    { media: '(prefers-color-scheme: dark)', color: '#1c1917' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-stone-50 font-sans text-stone-900 antialiased">{children}</body>
    </html>
  );
}
