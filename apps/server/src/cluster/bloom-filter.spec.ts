import { BloomFilter } from './bloom-filter';

describe('BloomFilter', () => {
  it('sizes itself with the standard formulas', () => {
    // n = 10 000, p = 0.001: m = 143 776 bits (about 17.6 KB), k = 10.
    const filter = BloomFilter.forCapacity(10_000, 0.001);
    expect(filter.bits).toBe(143_776);
    expect(filter.hashes).toBe(10);
  });

  it('never says "no" for an item that was added (no false negatives)', () => {
    const filter = BloomFilter.forCapacity(5_000, 0.01);
    const items = Array.from({ length: 5_000 }, (_, i) => `device-${i}`);
    items.forEach((item) => filter.add(item));
    expect(items.every((item) => filter.mightContain(item))).toBe(true);
    expect(filter.size).toBe(5_000);
  });

  it('is wrong about as often as the formula says for items never added', () => {
    const filter = BloomFilter.forCapacity(5_000, 0.01);
    for (let i = 0; i < 5_000; i++) filter.add(`added-${i}`);
    let wrong = 0;
    const tries = 50_000;
    for (let i = 0; i < tries; i++) if (filter.mightContain(`never-${i}`)) wrong += 1;
    const rate = wrong / tries;
    expect(filter.expectedFalsePositiveRate).toBeCloseTo(0.01, 2);
    // 1 % expected; between 0.5 % and 2 % allows for chance.
    expect(rate).toBeGreaterThan(0.005);
    expect(rate).toBeLessThan(0.02);
  });

  it('says "certainly not" for everything while it is empty', () => {
    const filter = BloomFilter.forCapacity(100, 0.01);
    expect(['a', 'b', '', 'ü'].some((item) => filter.mightContain(item))).toBe(false);
    expect(filter.expectedFalsePositiveRate).toBe(0);
  });

  it('gets worse when it holds more than it was made for', () => {
    const filter = BloomFilter.forCapacity(100, 0.01);
    for (let i = 0; i < 1_000; i++) filter.add(`x${i}`);
    expect(filter.expectedFalsePositiveRate).toBeGreaterThan(0.5);
  });

  it('refuses sizes that make no sense', () => {
    expect(() => new BloomFilter(4, 3)).toThrow(RangeError);
    expect(() => new BloomFilter(64, 0)).toThrow(RangeError);
    expect(() => BloomFilter.forCapacity(0, 0.01)).toThrow(RangeError);
    expect(() => BloomFilter.forCapacity(10, 1)).toThrow(RangeError);
  });
});
