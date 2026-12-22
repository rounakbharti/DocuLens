import type { Usage } from '@doculens/shared';
import { LocalTime } from '@/components/local-time';

const names: Record<string, string> = { voyage: 'Voyage AI (search)' };

/** How much of the AI quota was used today. */
export function UsageToday({ usage: { services, resetsAt } }: { usage: Usage }) {
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-5">
      <h2 className="font-semibold">AI usage today</h2>
      <p className="mt-1 text-sm leading-6 text-stone-600">
        Everyone who uses this DocuLens shares one free quota. Reading documents counts too, and
        asking the same question again doesn’t. The next day starts on <LocalTime iso={resetsAt} />.
      </p>
      {services.length === 0 ? (
        <p className="mt-4 text-sm font-medium">No requests yet.</p>
      ) : (
        <dl className="mt-4 divide-y divide-stone-200 border-t border-stone-200 text-sm">
          {services.map(({ service, requests, usedUp }) => (
            <div key={service} className="flex flex-wrap justify-between gap-x-4 py-2">
              <dt>{names[service] ?? service}</dt>
              <dd className="font-medium tabular-nums">
                {requests} {requests === 1 ? 'request' : 'requests'}
                {usedUp && <span className="text-red-700"> · used up</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
