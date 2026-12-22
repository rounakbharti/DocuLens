import Link from 'next/link';
import type { ReactNode } from 'react';
import { Lens } from '@/components/landing/lens';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col px-6 sm:px-10">
        <header className="flex items-center justify-between py-6">
          <Link href="/" className="rounded-lg">
            <Logo />
          </Link>
          <ThemeToggle />
        </header>
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          {children}
        </main>
      </div>
      <aside className="relative hidden flex-col justify-center overflow-hidden border-l border-line bg-sunken p-12 lg:flex">
        <div className="mx-auto w-full max-w-lg">
          <p className="font-serif text-4xl leading-tight font-medium tracking-tight">
            Ask a question. Get the sentence that proves the answer.
          </p>
          <div className="mt-10">
            <Lens />
          </div>
        </div>
      </aside>
    </div>
  );
}
