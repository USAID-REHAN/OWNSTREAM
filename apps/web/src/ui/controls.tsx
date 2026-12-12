import { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes, useId } from 'react';
import { cx } from '@/lib/format';
import { Icon, IconName } from './Icon';

const BUTTON = {
  primary: 'bg-teal text-teal-ink hover:bg-teal/85',
  secondary: 'border border-line bg-field text-text hover:border-muted',
  danger: 'border border-bad/50 text-bad hover:bg-bad/10',
  quiet: 'text-muted hover:bg-field hover:text-text',
} as const;

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof BUTTON;
  small?: boolean;
  icon?: IconName;
  /** Shows that the action is running and blocks a second click. */
  busy?: boolean;
}

export function buttonClass(look: keyof typeof BUTTON = 'secondary', small = false): string {
  return cx(
    'inline-flex items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
    small ? 'min-h-8 px-3 text-sm' : 'min-h-10 px-4',
    BUTTON[look],
  );
}

export function Button({ look, small, icon, busy, disabled, children, className, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={cx(buttonClass(look, small), className)} {...rest}>
      {busy ? <Spinner /> : icon && <Icon name={icon} size={small ? 16 : 18} />}
      {children}
    </button>
  );
}

/** A button that shows only an icon. The label is read by screen readers and shown as a tooltip. */
export function IconButton({ icon, label, className, ...rest }: { icon: IconName; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx('grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-field hover:text-text disabled:opacity-50', className)}
      {...rest}
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

export function Spinner() {
  return <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />;
}

const INPUT =
  'w-full rounded-lg border border-line bg-field px-3 py-2 text-text placeholder:text-muted/70 focus:border-teal focus:outline-none aria-invalid:border-bad disabled:opacity-60';

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
}

/** Ties the label, the hint and the error to the input, so they are read out together. */
function Field({ label, hint, error, className, children }: FieldProps & { children: (ids: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode }) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {children({ id, 'aria-describedby': note ? `${id}-note` : undefined, 'aria-invalid': error ? true : undefined })}
      {note && (
        <p id={`${id}-note`} className={cx('mt-1.5 text-sm', error ? 'text-bad' : 'text-muted')}>
          {note}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, hint, error, className, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(ids) => <input {...ids} {...rest} className={INPUT} />}
    </Field>
  );
}

export function TextArea({ label, hint, error, className, ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(ids) => <textarea rows={4} {...ids} {...rest} className={cx(INPUT, 'resize-y')} />}
    </Field>
  );
}

export function Select({ label, hint, error, className, children, ...rest }: FieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(ids) => (
        <select {...ids} {...rest} className={INPUT}>
          {children}
        </select>
      )}
    </Field>
  );
}

/** An on/off switch with its label on the left, as in the alert and rule lists. */
export function Switch({ label, hint, checked, onChange, disabled }: { label: string; hint?: ReactNode; checked: boolean; onChange(next: boolean): void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <span id={id} className="font-medium">
          {label}
        </span>
        {hint && <p className="text-sm text-muted">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50', checked ? 'bg-teal' : 'bg-line')}
      >
        <span className={cx('absolute top-0.5 left-0.5 size-5 rounded-full transition-transform', checked ? 'translate-x-5 bg-teal-ink' : 'bg-text')} />
      </button>
    </div>
  );
}
