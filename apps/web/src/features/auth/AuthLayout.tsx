import { FormEvent, ReactNode } from 'react';
import { Logo } from '@/layout/Logo';
import { cx } from '@/lib/format';
import { useRoomView } from '@/room/room-state';
import { GUTTER, useTitle } from '@/ui/layout';

/** The PC in its room, what Ownstream does, and the form on glass in front of it. */
export function AuthLayout({ title, about, children }: { title: string; about?: ReactNode; children: ReactNode }) {
  useTitle(title);
  useRoomView('signin');
  return (
    <div className={cx(GUTTER, 'flex min-h-dvh flex-col py-4')}>
      <header>
        <Logo />
      </header>
      <main className="grid flex-1 content-center items-center gap-8 py-3 sm:py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,26.5rem)] lg:gap-12">
        <div className="max-w-[40rem] space-y-4 max-md:hidden">
          <p className="title-huge leading-[1.04] font-[560] tracking-[-0.028em] text-balance [font-stretch:112%]">Your gaming PC, in any browser</p>
          <p className="max-w-[44ch] text-lg text-[#c3cad8]">Chat with AI on your own graphics card, and play your games from anywhere. Nobody in between can read your chats, including us.</p>
        </div>
        <div className="pane w-full max-w-[26.5rem] justify-self-center p-4 sm:p-6 md:justify-self-end">
          <h1 className="text-[1.65rem]">{title}</h1>
          {about && <div className="mt-2 text-muted">{about}</div>}
          <div className="mt-4">{children}</div>
        </div>
      </main>
      <p className="text-sm text-muted">A semester project by M. Usaidullah Rehan and M. Bilal, BSCS 5A</p>
    </div>
  );
}

export const onSubmit = (submit: (form: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  submit(new FormData(event.currentTarget));
};
