import Link from 'next/link';
import { primaryButton, secondaryButton } from '@/components/button';

const features = [
  {
    title: 'Answers with sources',
    body: 'Each answer points to the page and passage it came from, so you can check it yourself.',
  },
  {
    title: 'Honest about gaps',
    body: 'If your documents don’t cover a question, DocuLens says so instead of guessing.',
  },
  {
    title: 'Private to you',
    body: 'Your documents are visible only to you, and deleting one removes it for good.',
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-6">
      <header className="py-6 text-lg font-semibold tracking-tight">DocuLens</header>

      <main className="flex flex-1 flex-col justify-center py-16">
        <h1 className="max-w-3xl text-5xl font-semibold tracking-tight text-balance sm:text-6xl">
          See beyond your documents.
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-8 text-stone-600">
          Upload your PDFs, Word files and notes, then ask questions in plain language.
        </p>
        <div className="mt-8 flex gap-3">
          <Link href="/signup" className={primaryButton}>
            Get started
          </Link>
          <Link href="/login" className={secondaryButton}>
            Log in
          </Link>
        </div>

        <ul className="mt-16 grid gap-8 border-t border-stone-200 pt-10 sm:grid-cols-3">
          {features.map((feature) => (
            <li key={feature.title}>
              <h2 className="font-medium">{feature.title}</h2>
              <p className="mt-2 text-sm leading-6 text-stone-600">{feature.body}</p>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
