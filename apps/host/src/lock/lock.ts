import { paintTheme } from '@ownstream/look';
import type { LockApi, LockPage } from './lock-api';
import { padlock } from './padlock';

const lock = (window as unknown as { ownstreamLock: LockApi }).ownstreamLock;
const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Only the main screen has the password field. The others show the padlock and the time. */
const isMain = location.hash === '#main';

const form = get<HTMLFormElement>('form');
const field = get<HTMLInputElement>('password');
const eye = get<HTMLButtonElement>('eye');
const unlock = get<HTMLButtonElement>('unlock');
get('lock').append(padlock());

let asking = false;

lock.onPage((page: LockPage) => {
  paintTheme(document.documentElement, page.theme, page.playing ? 'streaming' : 'ai');
  document.body.dataset.open = String(page.open);
  document.body.dataset.playing = String(page.playing);
  get('lock').dataset.closed = String(!page.open);
  get('title').textContent = page.open ? 'Unlocked' : 'This PC is locked';
  const owner = page.ownerName ? `${page.ownerName}'s` : 'your';
  get('text').textContent = page.playing ? 'Somebody is playing on it through the website.' : 'The website can still use it.';
  get('label').textContent = `Password of ${owner} Ownstream account`;
  form.hidden = !isMain || !page.asking || page.open;
  get('hint').hidden = !isMain || page.asking || page.open;
  if (page.asking && !asking) {
    clear();
    show(false);
  }
  asking = page.asking;
  if (!form.hidden && document.activeElement === document.body) field.focus();
});

function clear(): void {
  field.value = '';
  get('problem').textContent = '';
}

function show(visible: boolean): void {
  field.type = visible ? 'text' : 'password';
  eye.textContent = visible ? 'Hide' : 'Show';
  eye.setAttribute('aria-pressed', String(visible));
}

eye.addEventListener('click', () => {
  show(field.type === 'password');
  field.focus();
});
window.addEventListener('focus', () => !form.hidden && field.focus());
window.addEventListener('keydown', (event) => {
  get('caps').hidden = !event.getModifierState('CapsLock');
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!field.value || unlock.disabled) return;
  unlock.disabled = true;
  unlock.textContent = 'Checking...';
  form.classList.remove('wrong');
  void lock
    .unlock(field.value)
    .catch(() => 'Something went wrong. Please try again')
    .then((problem) => {
      unlock.disabled = false;
      unlock.textContent = 'Unlock';
      field.value = '';
      get('problem').textContent = problem ?? '';
      if (!problem) return;
      form.classList.add('wrong');
      field.focus();
    });
});

function tick(): void {
  const now = new Date();
  get('time').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  get('date').textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}
tick();
setInterval(tick, 1_000);
lock.ready();
