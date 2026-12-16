import { describe, expect, it } from 'vitest';
import { clock, countdown, grouped, sameTitle, showDirectionMarks } from '../src/renderer/format';

describe('texts in the window', () => {
  it('count down to zero and not further', () => {
    const now = Date.parse('2026-12-12T10:00:00.000Z');
    expect(countdown('2026-12-12T10:05:00.000Z', now)).toBe('5:00');
    expect(countdown('2026-12-12T10:00:07.900Z', now)).toBe('0:07');
    expect(countdown('2026-12-12T09:00:00.000Z', now)).toBe('0:00');
  });

  it('show the date only when it was not today', () => {
    const at = new Date(2026, 11, 12, 21, 10);
    expect(clock(at.toISOString(), new Date(2026, 11, 12, 23, 0))).toBe('21:10');
    expect(clock(at.toISOString(), new Date(2026, 11, 14, 9, 0))).toBe('12 Dec 21:10');
  });

  it('make hidden direction marks visible, and leave Urdu text alone', () => {
    expect(showDirectionMarks('C:\\Games\\\u202Egnp.exe')).toBe('C:\\Games\\[U+202E]gnp.exe');
    expect(showDirectionMarks('یہ ایک نوٹ ہے')).toBe('یہ ایک نوٹ ہے');
  });

  it('split a code in two halves', () => {
    expect(grouped('482913')).toBe('482 913');
  });

  it('know the same game under a slightly different name', () => {
    expect(sameTitle('Mafia: Definitive Edition', 'MAFIA  Definitive Edition™')).toBe(true);
    expect(sameTitle('Pokémon', 'Pokemon')).toBe(true);
    expect(sameTitle('Mafia', 'Mafia II')).toBe(false);
    expect(sameTitle('', '!')).toBe(false);
  });
});
