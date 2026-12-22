/** The outline of a page while its content is on the way. */
export default function Loading() {
  return (
    <main id="content" aria-busy="true" className="flex-1 overflow-hidden">
      <p role="status" className="sr-only">
        Loading…
      </p>
      <div aria-hidden="true" className="mx-auto max-w-6xl animate-pulse px-4 py-10 sm:px-6">
        <div className="h-8 w-40 rounded-lg bg-line" />
        <div className="mt-6 h-32 rounded-2xl bg-line" />
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="h-44 rounded-2xl bg-line" />
          <div className="h-44 rounded-2xl bg-line" />
          <div className="h-44 rounded-2xl bg-line" />
        </div>
      </div>
    </main>
  );
}
