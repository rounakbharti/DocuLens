/** The outline of a page while its content is on the way. */
export default function Loading() {
  return (
    <main id="content" aria-busy="true" className="flex-1 overflow-hidden">
      <p role="status" className="sr-only">
        Loading…
      </p>
      <div aria-hidden="true" className="mx-auto max-w-5xl animate-pulse px-4 py-10 sm:px-6">
        <div className="h-8 w-40 rounded-lg bg-stone-200" />
        <div className="mt-6 h-32 rounded-xl bg-stone-200" />
        <div className="mt-8 space-y-3">
          <div className="h-16 rounded-xl bg-stone-200" />
          <div className="h-16 rounded-xl bg-stone-200" />
          <div className="h-16 rounded-xl bg-stone-200" />
        </div>
      </div>
    </main>
  );
}
