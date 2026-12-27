import { padlock } from '../lock/padlock';
import type { WindowState } from '../main/window-api';
import { get, host, onClick, once, send, setText, show, showMessage } from './dom';

/** The knob slides over and the padlock closes before the screen is covered. */
const CLOSING_MS = 620;

const knob = get<HTMLButtonElement>('lock');
const dialog = get<HTMLDialogElement>('lock-setup');
const field = get<HTMLInputElement>('lock-password');
const reveal = get<HTMLInputElement>('lock-reveal');
get('lock-knob').append(padlock());

let ready = false;
let closing = false;

/** The button that locks this PC. */
export function renderLock({ lock, device }: WindowState): void {
  ready = lock.ready;
  show('lock', lock.available);
  if (!closing) turn(lock.locked);
  setText('lock-label', `Password of ${device.ownerName ? `${device.ownerName}'s` : 'your'} Ownstream account`);
}

function turn(closed: boolean): void {
  knob.dataset.closed = String(closed);
  knob.setAttribute('aria-checked', String(closed));
}

/** Closes the padlock, then locks. It opens again when that did not work. */
async function lockNow(): Promise<void> {
  closing = true;
  turn(true);
  await new Promise((done) => setTimeout(done, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : CLOSING_MS));
  const worked = await send(host.command({ cmd: 'lock', password: null }));
  closing = false;
  if (!worked) turn(false);
}

function ask(): void {
  field.value = '';
  reveal.checked = false;
  field.type = 'password';
  showMessage('lock-problem', null);
  dialog.showModal();
  field.focus();
}

onClick('lock', () => (ready ? once(knob, lockNow) : ask()));
onClick('lock-cancel', () => dialog.close());
dialog.addEventListener('close', () => (field.value = ''));
reveal.addEventListener('change', () => (field.type = reveal.checked ? 'text' : 'password'));
get<HTMLFormElement>('lock-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!field.value) return showMessage('lock-problem', 'Enter the password first');
  const yes = get<HTMLButtonElement>('lock-yes');
  setText('lock-yes', 'Checking...');
  void once(yes, async () => {
    const worked = await send(host.command({ cmd: 'lock', password: field.value }), 'lock-problem');
    setText('lock-yes', 'Lock now');
    if (worked) dialog.close();
    else field.select();
  });
});
