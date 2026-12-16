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
    <div className={cx(GUTTER, 'flex min-h-dvh flex-col py-5')}>
      <header>
        <Logo />
      </header>
      <main className="flex flex-1 flex-col items-start justify-center gap-7 py-8 max-md:justify-end">
        <div className="max-w-[40rem] space-y-4 max-md:hidden">
          <p className="title-huge leading-[1.04] font-[560] tracking-[-0.028em] text-balance [font-stretch:112%]">Your gaming PC, in any browser</p>
          <p className="max-w-[44ch] text-lg text-[#c3cad8]">Chat with AI on your own graphics card, and play your games from anywhere. Nobody in between can read your chats, including us.</p>
        </div>
        <div className="pane w-full max-w-[26.5rem] p-6 sm:p-7">
          <h1 className="text-[1.65rem]">{title}</h1>
          {about && <div className="mt-2 text-muted">{about}</div>}
          <div className="mt-5">{children}</div>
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
