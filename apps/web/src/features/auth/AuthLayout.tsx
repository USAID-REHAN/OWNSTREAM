import { FormEvent, ReactNode, useEffect } from 'react';
import { Logo } from '@/layout/Logo';
import { Icon } from '@/ui/Icon';

/** Two columns: what Ownstream does on the left, the form on the right. */
export function AuthLayout({ title, about, children }: { title: string; about?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | Ownstream`;
  }, [title]);
  return (
    <div className="grid min-h-dvh max-lg:grid-rows-[auto_1fr] lg:grid-cols-[1.15fr_1fr]">
      <div className="flex flex-col justify-between gap-10 border-line bg-rail p-6 max-lg:border-b sm:p-10 lg:border-r lg:p-14">
        <Logo />
        <div className="max-w-xl max-lg:hidden">
          <p className="mb-8 font-display text-4xl leading-[1.12] font-extrabold tracking-tight text-balance xl:text-5xl">Your own PC, in any browser</p>
          <EncryptedLink />
          <ul className="mt-8 space-y-3 text-lg text-muted">
            <li>Chat with AI that runs on your own graphics card.</li>
            <li>Nobody in between can read your questions or answers, including us.</li>
            <li>Start your games and watch your PC from anywhere.</li>
          </ul>
        </div>
        <p className="text-sm text-muted max-lg:hidden">A semester project by M. Usaidullah Rehan and M. Bilal, BSCS 5A.</p>
      </div>
      <main className="flex justify-center p-6 max-lg:pt-12 sm:p-10 lg:items-center">
        <div className="w-full max-w-sm">
          <h1 className="text-3xl">{title}</h1>
          {about && <div className="mt-2 text-muted">{about}</div>}
          <div className="mt-7">{children}</div>
        </div>
      </main>
    </div>
  );
}

/** The browser and the PC, joined by the same line that the app shows at the top of every page. */
function EncryptedLink() {
  return (
    <div className="flex items-center gap-4 text-teal" role="img" aria-label="This browser and your PC, joined by an encrypted link">
      <Icon name="laptop" size={72} className="shrink-0 [stroke-width:1.1]" />
      <svg viewBox="0 0 220 40" className="min-w-0 flex-1" aria-hidden="true">
        <path d="M4 20h212" stroke="currentColor" strokeWidth="2.5" strokeDasharray="7 5" strokeLinecap="round" className="link-flow" />
        <circle cx="110" cy="20" r="19" fill="var(--color-rail)" />
        <path d="M101 19h18v12h-18zM104.5 19v-4a5.5 5.5 0 0 1 11 0v4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      </svg>
      <Icon name="pc" size={84} className="shrink-0 [stroke-width:1]" />
    </div>
  );
}

export const onSubmit = (submit: (form: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  submit(new FormData(event.currentTarget));
};
