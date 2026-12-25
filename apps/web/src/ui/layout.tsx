import { ReactNode, useEffect } from 'react';
import type { ViewName } from '@ownstream/look/stage';
import { cx } from '@/lib/format';
import { useRoomView } from '@/room/room-state';

/** The space every page keeps to the edge of the window. */
export const GUTTER = 'px-[clamp(1.1rem,3.4vw,3.25rem)]';

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} | Ownstream`;
  }, [title]);
}

interface PageProps {
  title: string;
  about?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  /** One column of text and forms, with the PC next to it. */
  narrow?: boolean;
  view?: ViewName;
  /** The scene stands still, because the page shows a game. */
  quiet?: boolean;
}

/** Page title, what the page is for, and the main action on the right. */
export function Page({ title, about, action, children, narrow, view = 'page', quiet }: PageProps) {
  useTitle(title);
  useRoomView(view, quiet);
  return (
    <div className={cx(GUTTER, 'w-full space-y-4 pt-2 pb-6 sm:pt-4', narrow ? 'max-w-[52rem]' : 'max-w-[84rem]')}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.75rem,2.5vw,2.25rem)]">{title}</h1>
          {about && <p className="mt-1 max-w-[60ch] text-pretty text-sm text-[#c3cad8]">{about}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

export function Panel({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('pane p-4 sm:p-5', className)}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-[1.15rem]">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
