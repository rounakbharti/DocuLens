import Link from 'next/link';
import type { ReactNode } from 'react';
import { primaryButton, secondaryButton } from '@/components/button';
import { Icon } from '@/components/icons';
import { Lens } from '@/components/landing/lens';
import { ProductPreview } from '@/components/landing/product-preview';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { slogan } from '@/lib/site';

const features: { title: string; body: string; picture: ReactNode }[] = [
  {
    title: 'Every answer shows its source',
    body: 'A number next to each sentence opens the passage it came from, with the quote highlighted. If your documents don’t have the answer, DocuLens says so.',
    picture: (
      <p className="font-serif text-lg leading-8">
        Pets are welcome{' '}
        <mark className="rounded-sm bg-mark px-0.5 text-mark-ink">with the landlord’s consent</mark>{' '}
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 align-middle font-sans text-xs font-semibold text-on-brand">
          1
        </span>
      </p>
    ),
  },
  {
    title: 'Only you can see your documents',
    body: 'The database itself keeps accounts apart. Deleting a document removes the file, its text and its quotes for good.',
    picture: (
      <p className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-medium shadow-card">
        <span className="flex size-8 items-center justify-center rounded-lg bg-brand-soft text-brand-ink">
          <Icon name="lock" />
        </span>
        Lease agreement
        <span className="ml-auto text-xs text-faint">Only you</span>
      </p>
    ),
  },
  {
    title: 'Always the latest version',
    body: 'Upload a new version and answers come from it as soon as it is ready. Earlier answers keep the quote they were based on.',
    picture: (
      <div className="text-sm font-medium">
        <p className="mx-4 flex justify-between rounded-t-xl border border-b-0 border-line bg-sunken px-4 py-2 text-faint">
          Version 2 <span className="text-xs">Replaced</span>
        </p>
        <p className="flex justify-between rounded-xl border border-line bg-surface px-4 py-3 shadow-lift">
          Version 3 <span className="text-xs text-ok">Used for answers</span>
        </p>
      </div>
    ),
  },
];

const steps = [
  {
    title: 'Add your documents',
    body: 'PDFs, Word files, Markdown and plain text. Scanned pages and tables are read too.',
  },
  {
    title: 'Ask in your own words',
    body: 'About one document or all of them at once, with follow-up questions.',
  },
  {
    title: 'Check the source',
    body: 'Open the page behind any sentence and read the original yourself.',
  },
];

export default function HomePage() {
  return (
    <div className="overflow-x-clip">
      <header className="mx-auto flex max-w-6xl items-center gap-2 px-5 py-5 sm:px-8">
        <Logo />
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <Link
            href="/login"
            className="rounded-lg px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
          >
            Log in
          </Link>
          <Link href="/signup" className={`${primaryButton} hidden sm:inline-flex`}>
            Sign up
          </Link>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-12 pb-24 sm:px-8 sm:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:pb-32">
          <div className="animate-settle">
            <h1 className="font-serif text-6xl leading-[0.98] font-medium tracking-[-0.035em] sm:text-7xl xl:text-[5.5rem]">
              {slogan}
            </h1>
            <p className="mt-7 max-w-md text-lg leading-8 text-muted">
              Ask your PDFs, Word files and notes a question. DocuLens answers in plain language and
              shows the exact sentence that proves it.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/signup" className={`${primaryButton} px-6 py-3 text-base`}>
                Get started
                <Icon name="arrow" />
              </Link>
              <a href="#how" className={`${secondaryButton} px-6 py-3 text-base`}>
                See how it works
              </a>
            </div>
          </div>
          <div className="animate-settle">
            <Lens />
          </div>
        </section>

        <section
          aria-labelledby="preview"
          className="border-y border-line bg-[linear-gradient(to_bottom,var(--color-brand-soft),var(--color-canvas))] px-5 py-20 sm:px-8 sm:py-28"
        >
          <div className="mx-auto max-w-272">
            <h2
              id="preview"
              className="max-w-2xl font-serif text-4xl leading-tight font-medium tracking-tight sm:text-5xl"
            >
              Read the answer. Then read the proof.
            </h2>
            <div className="mt-12 reveal">
              <ProductPreview />
            </div>
          </div>
        </section>

        <section
          aria-label="What you can rely on"
          className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28"
        >
          <ul className="grid gap-5 lg:grid-cols-3">
            {features.map(({ title, body, picture }) => (
              <li
                key={title}
                className="flex flex-col rounded-2xl border border-line bg-surface p-6 shadow-card reveal"
              >
                <div className="flex h-36 flex-col justify-center rounded-xl bg-sunken px-5">
                  {picture}
                </div>
                <h2 className="mt-6 font-serif text-2xl leading-snug font-medium tracking-tight">
                  {title}
                </h2>
                <p className="mt-2 leading-7 text-muted">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="how" className="scroll-mt-8 border-t border-line px-5 py-20 sm:px-8 sm:py-28">
          <div className="mx-auto max-w-272">
            <h2 className="font-serif text-4xl font-medium tracking-tight sm:text-5xl">
              How it works
            </h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3">
              {steps.map(({ title, body }, i) => (
                <li key={title} className="border-t-2 border-brand pt-5 reveal">
                  <span aria-hidden="true" className="font-serif text-5xl text-brand-ink">
                    {i + 1}
                  </span>
                  <h3 className="mt-3 text-lg font-semibold">{title}</h3>
                  <p className="mt-2 leading-7 text-muted">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="px-5 pb-20 sm:px-8">
          <div className="relative mx-auto max-w-272 overflow-hidden rounded-3xl bg-[#1c1650] px-6 py-16 text-center text-on-brand sm:py-20">
            <div
              aria-hidden="true"
              className="absolute -top-48 left-1/2 size-96 -translate-x-1/2 rounded-full opacity-40 blur-3xl dispersion"
            />
            <div className="relative">
              <h2 className="mx-auto max-w-2xl font-serif text-4xl leading-tight font-medium tracking-tight sm:text-5xl">
                Put your first document under the lens.
              </h2>
              <Link
                href="/signup"
                className="mt-8 inline-flex items-center gap-2 rounded-lg bg-[#ffe27a] px-6 py-3 font-medium text-[#1c1700] transition hover:brightness-105 focus-visible:outline-on-brand active:translate-y-px"
              >
                Create your account
                <Icon name="arrow" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-8 text-sm text-muted sm:px-8">
          <Logo />
          <p>{slogan}</p>
          <nav aria-label="Account" className="ml-auto flex gap-5">
            <Link href="/login" className="underline-offset-4 hover:text-ink hover:underline">
              Log in
            </Link>
            <Link href="/signup" className="underline-offset-4 hover:text-ink hover:underline">
              Sign up
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
