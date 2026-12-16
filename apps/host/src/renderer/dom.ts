import type { HostCommand } from '../core/host-state';
import type { ShellAction, WindowApi } from '../main/window-api';

// The page only shows the state it gets and sends commands back. Text from the website is always set
// with textContent, so it can never become part of the page.
declare global {
  interface Window {
    ownstream: WindowApi;
  }
}

export const host = window.ownstream;

export function get<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no element "${id}"`);
  return element as T;
}

export function create<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

export function button(text: string, className: string, work: () => unknown): HTMLButtonElement {
  const element = create('button', className, text);
  element.type = 'button';
  element.addEventListener('click', () => void work());
  return element;
}

/** Changes the text only when it is different, so screen readers do not read it again. */
export function setText(id: string, text: string): void {
  const element = get(id);
  if (element.textContent !== text) element.textContent = text;
}

export function show(id: string, visible: boolean): void {
  get(id).hidden = !visible;
}

/** Shows a message in its own line, or hides the line. */
export function showMessage(id: string, text: string | null): void {
  setText(id, text ?? '');
  show(id, text !== null && text !== '');
}

/** Adds and removes only what changed, so a button the user is about to press stays where it is. */
export function syncList<T>(list: HTMLElement, items: readonly T[], keyOf: (item: T) => string, make: (item: T) => HTMLElement): void {
  const old = new Map([...list.children].map((child) => [(child as HTMLElement).dataset.key, child as HTMLElement]));
  const wanted = items.map((item) => {
    const key = keyOf(item);
    const element = old.get(key) ?? make(item);
    element.dataset.key = key;
    old.delete(key);
    return element;
  });
  for (const element of old.values()) element.remove();
  wanted.forEach((element, i) => {
    if (list.children[i] !== element) list.insertBefore(element, list.children[i] ?? null);
  });
}

// ---- Commands ----------------------------------------------------------------------------------------

export async function send(work: Promise<string | null>, errorLine = 'error'): Promise<boolean> {
  const problem = await work.catch(() => 'Something went wrong. Please try again.');
  showMessage(errorLine, problem);
  if (problem && errorLine === 'error') get('content').scrollTop = 0;
  return problem === null;
}

export const command = (value: HostCommand) => send(host.command(value));
export const shell = (value: ShellAction) => send(host.shell(value));

export function onClick(id: string, work: () => unknown): void {
  get(id).addEventListener('click', () => void work());
}

/** Keeps a button disabled until its work is done. */
export async function once(element: HTMLButtonElement, work: () => Promise<unknown>): Promise<void> {
  element.disabled = true;
  try {
    await work();
  } finally {
    element.disabled = false;
  }
}

export function onClickOnce(id: string, work: () => Promise<unknown>): void {
  const element = get<HTMLButtonElement>(id);
  element.addEventListener('click', () => void once(element, work));
}

// ---- One question before something is deleted ------------------------------------------------------------

/** Asks in a small window of the page. work returns a problem in plain words, or null when it is done. */
export function confirmThen(question: { title: string; text: string; yes: string }, work: () => Promise<string | null>): void {
  const dialog = get<HTMLDialogElement>('confirm');
  const yes = get<HTMLButtonElement>('confirm-yes');
  setText('confirm-title', question.title);
  setText('confirm-text', question.text);
  setText('confirm-yes', question.yes);
  showMessage('confirm-problem', null);
  get('confirm-no').onclick = () => dialog.close();
  yes.onclick = () =>
    void once(yes, async () => {
      if (await send(work(), 'confirm-problem')) dialog.close();
    });
  dialog.showModal();
}
