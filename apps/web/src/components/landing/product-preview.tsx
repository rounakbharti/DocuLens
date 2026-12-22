import { Icon } from '@/components/icons';
import { LogoMark } from '@/components/logo';

const chip =
  'mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 align-text-top text-xs font-semibold';

const conversations = ['Rent and deposit', 'Notice period', 'Who pays for repairs?'];

/** The app with a made-up lease, as a picture. Nothing in it can be used. */
export function ProductPreview() {
  return (
    <figure>
      <div className="overflow-hidden rounded-2xl border border-line-strong bg-surface text-sm shadow-float">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <LogoMark className="size-5" />
          <span className="font-semibold">DocuLens</span>
          <span className="rounded-md bg-brand-soft px-2 py-1 text-xs font-medium text-brand-ink">
            Chat
          </span>
        </div>
        <div className="grid md:grid-cols-[1fr_20rem] lg:grid-cols-[13rem_1fr_22rem]">
          <ul className="hidden space-y-1 border-r border-line p-3 lg:block">
            {conversations.map((title, i) => (
              <li
                key={title}
                className={`truncate rounded-lg px-3 py-2 ${i === 0 ? 'bg-brand-soft font-medium text-brand-ink' : 'text-muted'}`}
              >
                {title}
              </li>
            ))}
          </ul>

          <div className="flex flex-col gap-6 p-5 sm:p-8">
            <p className="ml-auto w-fit rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-on-brand">
              How much do I pay before I move in?
            </p>
            <div className="flex gap-3">
              <LogoMark className="mt-0.5 size-6" />
              <div className="leading-7 sm:text-base sm:leading-8">
                <p>
                  The monthly rent is $1,250.
                  <span className={`${chip} bg-brand-soft text-brand-ink`}>1</span> The security
                  deposit equals two months of rent.
                  <span className={`${chip} bg-brand text-on-brand`}>2</span>
                </p>
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-2.5 py-1 text-xs font-medium text-ok">
                  <Icon name="check" className="size-3.5" />
                  Verified quotes
                </p>
              </div>
            </div>
            <div className="mt-auto flex items-center justify-between gap-3 rounded-xl border border-line-strong py-2 pr-2 pl-4 text-faint">
              Ask a question
              <span className="rounded-lg bg-brand px-3 py-1.5 font-medium text-on-brand">Ask</span>
            </div>
          </div>

          <div className="border-t border-line bg-sunken p-5 sm:p-6 md:border-t-0 md:border-l">
            <p className="font-serif text-xl font-medium">Lease agreement</p>
            <p className="mt-2 flex gap-2 text-xs font-medium">
              <span className="rounded-full bg-brand-soft px-2.5 py-1 text-brand-ink">Page 2</span>
              <span className="rounded-full bg-hover px-2.5 py-1 text-muted">Version 3</span>
            </p>
            <p className="mt-4 rounded-xl border border-line bg-surface p-4 font-serif text-base leading-7">
              <mark className="rounded-sm bg-mark text-mark-ink">
                The security deposit equals two months of rent.
              </mark>{' '}
              It is paid back within thirty days after the end of the lease, less the cost of
              repairs.
            </p>
          </div>
        </div>
      </div>
      <figcaption className="mt-4 text-center text-sm text-faint">
        An example with a made-up lease. The second source is open.
      </figcaption>
    </figure>
  );
}
