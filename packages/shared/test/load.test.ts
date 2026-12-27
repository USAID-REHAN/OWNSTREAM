import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HEAVY_LOAD_BEATS, heavyLoadText, LoadReading, LoadWatch } from '../src';

const calm: LoadReading = { cpu: 20, gpu: 10, ram: 50, mode: 'ai' };
const after = (watch: LoadWatch, reading: Partial<LoadReading>, beats = HEAVY_LOAD_BEATS) => {
  let last: string[] = [];
  for (let i = 0; i < beats; i++) last = watch.next({ ...calm, ...reading });
  return last;
};

describe('LoadWatch', () => {
  it('warns only when a part stays full, and stops when it has room again', () => {
    const watch = new LoadWatch();
    assert.deepEqual(after(watch, { ram: 95 }, HEAVY_LOAD_BEATS - 1), []);
    assert.deepEqual(after(watch, { ram: 95 }, 1), ['ram']);
    assert.deepEqual(after(watch, {}, 1), []);
    assert.deepEqual(after(watch, { ram: 95 }, 1), [], 'the count starts again');
  });

  it('lets a game use the whole graphics card, but not a program next to the AI', () => {
    assert.deepEqual(after(new LoadWatch(), { gpu: 99, mode: 'streaming' }), []);
    assert.deepEqual(after(new LoadWatch(), { gpu: 99 }), ['gpu']);
  });

  it('ignores a missing reading', () => assert.deepEqual(after(new LoadWatch(), { cpu: null, gpu: null, ram: null }), []));

  it('names the full parts in one sentence', () => {
    assert.match(heavyLoadText(['ram']), /its memory is almost full/);
    assert.match(heavyLoadText(['cpu', 'ram']), /its processor and memory are almost full/);
  });
});
