import { ReactNode, useEffect } from 'react';
import { cx } from '@/lib/format';

/** Page title, what the page is for, and the main action on the right. */
export function Page({ title, about, action, children }: { title: string; about?: ReactNode; action?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | Ownstream`;
  }, [title]);
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-8 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[1.75rem] leading-tight">{title}</h1>
          {about && <p className="mt-1 max-w-[65ch] text-pretty text-muted">{about}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

export function Panel({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-2xl border border-line bg-panel p-5', className)}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-lg">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** A labelled bar from 0 to 100 percent. */
export function Meter({ label, value }: { label: string; value: number | null }) {
  const percent = value === null ? null : Math.round(value);
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span className="text-muted">{label}</span>
        <span className="font-medium tabular-nums">{percent === null ? 'No reading' : `${percent}%`}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? 0}
        aria-valuetext={percent === null ? 'No reading' : `${percent}%`}
        className="h-2 overflow-hidden rounded-full bg-field"
      >
        <div className={cx('h-full rounded-full transition-[width] duration-700', (percent ?? 0) >= 90 ? 'bg-warn' : 'bg-teal')} style={{ width: `${percent ?? 0}%` }} />
      </div>
    </div>
  );
}
