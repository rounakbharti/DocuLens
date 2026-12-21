import Link from 'next/link';
import type { ReactNode } from 'react';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-6">
      <header className="py-6">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          DocuLens
        </Link>
      </header>
      <main className="mx-auto w-full max-w-sm flex-1 py-12 sm:py-20">{children}</main>
    </div>
  );
}
