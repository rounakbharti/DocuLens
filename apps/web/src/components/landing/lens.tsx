'use client';

import { useState, type CSSProperties, type PointerEvent } from 'react';

/** Where the quote is, which is where the lens rests. */
const REST = { x: 50, y: 53 };

function Page() {
  return (
    <>
      <span className="block text-[1.35em] font-semibold">Lease agreement</span>
      <span className="mt-[0.8em] block">
        1. The landlord lets the flat at 14 Harbour Street to the tenant for a term of one year,
        starting on the first of March. The rent is due on the first day of each month.
      </span>
      <span className="my-[0.8em] block text-center">
        <mark className="rounded-[0.15em] bg-mark px-[0.15em] whitespace-nowrap text-mark-ink">
          The rent is 1,250 dollars.
        </mark>
      </span>
      <span className="block">
        2. The security deposit equals two months of rent. It is paid back within thirty days after
        the end of the lease, less the cost of repairs. Heating is included in the rent.
      </span>
    </>
  );
}

/** A page that is out of focus, except under a lens. The lens follows the pointer. */
export function Lens() {
  const [position, setPosition] = useState<{ x: number; y: number }>();

  function follow({ currentTarget, clientX, clientY }: PointerEvent) {
    const { left, top, width, height } = currentTarget.getBoundingClientRect();
    setPosition({ x: ((clientX - left) / width) * 100, y: ((clientY - top) / height) * 100 });
  }

  const style = position && {
    '--lens-x': `${position.x}%`,
    '--lens-y': `${position.y}%`,
  };

  return (
    <div
      role="img"
      aria-label="A blurred lease that becomes sharp under a lens. One sentence is highlighted: The rent is 1,250 dollars."
      onPointerMove={follow}
      onPointerLeave={() => setPosition(REST)}
      style={style as CSSProperties | undefined}
      className={`relative cursor-none touch-pan-y select-none [--lens-size:13.5rem] sm:[--lens-size:16.5rem] ${position ? 'transition-[--lens-x,--lens-y] duration-300 ease-out' : 'animate-lens'}`}
    >
      <div className="rounded-2xl border border-line bg-surface p-[1.75em] font-serif text-[0.95rem] leading-relaxed text-ink shadow-float sm:text-lg">
        <div className="opacity-45 blur-[3px]">
          <Page />
        </div>
      </div>

      <div className="pointer-events-none absolute top-(--lens-y) left-(--lens-x) size-(--lens-size) -translate-1/2 scale-110 rounded-full opacity-60 blur-2xl dispersion" />

      {/* The same page once more, sharp and larger, but only where the lens is. */}
      <div className="pointer-events-none absolute inset-0 origin-[var(--lens-x)_var(--lens-y)] scale-[1.18] rounded-2xl bg-surface p-[1.75em] font-serif text-[0.95rem] leading-relaxed text-ink [clip-path:circle(calc(var(--lens-size)/2.36)_at_var(--lens-x)_var(--lens-y))] sm:text-lg">
        <Page />
      </div>

      <div className="pointer-events-none absolute top-(--lens-y) left-(--lens-x) size-(--lens-size) -translate-1/2">
        <div className="absolute inset-0 rounded-full p-[5px] [mask:radial-gradient(closest-side,transparent_calc(100%-5px),#000_calc(100%-4.5px))] dispersion" />
        <div className="absolute inset-[5px] rounded-full bg-[radial-gradient(circle_at_30%_22%,rgb(255_255_255/0.18),transparent_35%)] shadow-[inset_0_0_14px_rgb(81_67_230/0.22)]" />
      </div>
    </div>
  );
}
