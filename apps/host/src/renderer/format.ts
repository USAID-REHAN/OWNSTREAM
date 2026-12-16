/** Small text helpers of the window, apart from the page so they can be tested. */

/** "4:07", never below "0:00". */
export function countdown(until: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor((Date.parse(until) - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** "21:10", with the date in front when it was not today. */
export function clock(at: string, now = new Date()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return time;
  return `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}

/**
 * Makes characters visible that turn the direction of the text around. With them a program called
 * "exe.gnp" can look like "png.exe", and the person would allow something else than they read.
 */
export function showDirectionMarks(text: string): string {
  return text.replace(/[‪-‮⁦-⁩]/g, (c) => `[U+${c.charCodeAt(0).toString(16).toUpperCase()}]`);
}

/** Easier to read and to compare: "482 913". */
export function grouped(code: string): string {
  return code.replace(/^(\d{3})(\d{3})$/, '$1 $2');
}

/** True for "Mafia II" and "MAFIA II™": the same letters and digits, whatever is between them. */
export function sameTitle(a: string, b: string): boolean {
  const key = (title: string) => title.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return key(a) !== '' && key(a) === key(b);
}
