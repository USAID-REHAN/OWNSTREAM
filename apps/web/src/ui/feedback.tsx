import { ReactNode, useEffect, useId, useRef } from 'react';
import { cx, errorText } from '@/lib/format';
import { Store, useStore } from '@/lib/store';
import { Button, IconButton } from './controls';
import { Icon } from './Icon';

type Tone = 'good' | 'warn' | 'bad' | 'teal' | 'neutral';

const PILL: Record<Tone, string> = {
  good: 'bg-good/15 text-good',
  warn: 'bg-warn/15 text-warn',
  bad: 'bg-bad/15 text-bad',
  teal: 'bg-teal/15 text-teal',
  neutral: 'bg-field text-muted',
};

export function Pill({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-medium whitespace-nowrap', PILL[tone])}>{children}</span>;
}

const NOTICE: Record<'warn' | 'bad' | 'teal', string> = {
  warn: 'border-warn/40 bg-warn/10 text-warn',
  bad: 'border-bad/40 bg-bad/10 text-bad',
  teal: 'border-teal/40 bg-teal/10 text-teal',
};

/** A message that belongs to the page or form it is in. */
export function Notice({ tone = 'warn', children, action }: { tone?: keyof typeof NOTICE; children: ReactNode; action?: ReactNode }) {
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={cx('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border px-4 py-2.5', NOTICE[tone])}>
      <p className="min-w-0 flex-1 basis-60">{children}</p>
      {action}
    </div>
  );
}

export function ErrorNotice({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null;
  return (
    <Notice
      tone="bad"
      action={
        retry && (
          <Button small onClick={retry}>
            Try again
          </Button>
        )
      }
    >
      {errorText(error)}
    </Notice>
  );
}

/** Grey bars in the shape of the list that is loading. */
export function Loading({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-lg bg-field/60" />
      ))}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-line px-5 py-6">
      <h3 className="text-base">{title}</h3>
      {children && <div className="max-w-[60ch] text-muted">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

// ---- Dialogs ------------------------------------------------------------------------------------

/** Uses the browser's own dialog element: it keeps the focus inside and closes with Escape. */
export function Dialog({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className={cx(
        'm-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border border-line bg-panel p-6 text-text backdrop:bg-black/60',
        wide ? 'max-w-2xl' : 'max-w-md',
      )}
    >
      <div className="mb-4 flex items-start justify-between gap-4">
        <h2 id={id} className="text-xl">
          {title}
        </h2>
        <IconButton icon="close" label="Close" onClick={onClose} className="-mt-1 -mr-2" />
      </div>
      {children}
    </dialog>
  );
}

export function ConfirmDialog({ title, children, confirm, onConfirm, onClose, busy, error, look = 'danger' }: {
  title: string;
  children: ReactNode;
  confirm: string;
  onConfirm(): void;
  onClose(): void;
  busy?: boolean;
  error?: unknown;
  look?: 'danger' | 'primary';
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="space-y-4">
        <div className="text-muted">{children}</div>
        <ErrorNotice error={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button look={look} busy={busy} onClick={onConfirm}>
            {confirm}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

// ---- Short messages at the bottom of the screen ---------------------------------------------------

interface Toast {
  id: number;
  text: string;
  tone: 'good' | 'bad';
}

const toasts = new Store<Toast[]>([]);
let nextToast = 1;

export function toast(text: string, tone: Toast['tone'] = 'good'): void {
  const id = nextToast++;
  toasts.set((list) => [...list.slice(-2), { id, text, tone }]);
  setTimeout(() => toasts.set((list) => list.filter((t) => t.id !== id)), tone === 'bad' ? 8_000 : 4_000);
}

export const toastError = (error: unknown): void => toast(errorText(error), 'bad');

export function Toasts() {
  const list = useStore(toasts);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2">
      {list.map((t) => (
        <div key={t.id} className={cx('flex max-w-md items-center gap-3 rounded-lg border bg-panel px-4 py-2.5', t.tone === 'bad' ? 'border-bad/60' : 'border-teal/60')}>
          <Icon name={t.tone === 'bad' ? 'warning' : 'check'} size={18} className={t.tone === 'bad' ? 'text-bad' : 'text-teal'} />
          {t.text}
        </div>
      ))}
    </div>
  );
}
