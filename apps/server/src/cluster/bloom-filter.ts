import { createHash } from 'node:crypto';

/**
 * A Bloom filter: a bit array that answers "is this item in the set?" with "certainly not" or "maybe".
 *
 * Adding an item sets k bits, chosen by k hash functions. Asking checks the same k bits: if one is 0 the item
 * was never added (no false negatives); if all are 1 it was probably added, because other items may have set
 * those bits by chance (false positives). Items cannot be removed; the filter is built again instead.
 *
 * Ownstream puts one in front of the list of revoked tokens: almost every request carries a token that was
 * never revoked, and for those the filter answers at once, from memory, without asking Redis or the database.
 *
 * Sizing for n items and a false positive rate p (both formulas are the standard ones):
 *   m = -n * ln(p) / (ln 2)^2   bits
 *   k = (m / n) * ln 2          hash functions
 */
export class BloomFilter {
  readonly bits: number;
  readonly hashes: number;
  private readonly array: Uint8Array;
  private added = 0;

  constructor(bits: number, hashes: number) {
    if (!Number.isInteger(bits) || bits < 8) throw new RangeError('A Bloom filter needs at least 8 bits');
    if (!Number.isInteger(hashes) || hashes < 1 || hashes > 32) throw new RangeError('A Bloom filter needs 1 to 32 hash functions');
    this.bits = bits;
    this.hashes = hashes;
    this.array = new Uint8Array(Math.ceil(bits / 8));
  }

  /** A filter for about `items` entries that is wrong for at most `falsePositiveRate` of the items never added. */
  static forCapacity(items: number, falsePositiveRate: number): BloomFilter {
    if (items < 1 || falsePositiveRate <= 0 || falsePositiveRate >= 1) throw new RangeError('Give at least one item and a rate between 0 and 1');
    const bits = Math.ceil((-items * Math.log(falsePositiveRate)) / Math.LN2 ** 2);
    const hashes = Math.max(1, Math.round((bits / items) * Math.LN2));
    return new BloomFilter(Math.max(8, bits), Math.min(32, hashes));
  }

  add(item: string): void {
    for (const bit of this.positions(item)) this.array[bit >>> 3] |= 1 << (bit & 7);
    this.added += 1;
  }

  /** False means certainly never added. True means probably added. */
  mightContain(item: string): boolean {
    for (const bit of this.positions(item)) if ((this.array[bit >>> 3] & (1 << (bit & 7))) === 0) return false;
    return true;
  }

  get size(): number {
    return this.added;
  }

  /** The false positive rate to expect now: (1 - e^(-k*n/m))^k. */
  get expectedFalsePositiveRate(): number {
    return (1 - Math.exp((-this.hashes * this.added) / this.bits)) ** this.hashes;
  }

  /**
   * The k bit positions of an item. Kirsch and Mitzenmacher showed that two hashes are enough:
   * g_i(x) = h1(x) + i * h2(x) mod m behaves like k independent hash functions. h1 and h2 are two 32 bit
   * parts of one SHA-256, so an attacker cannot pick items that all land on the same bits.
   */
  private positions(item: string): number[] {
    const digest = createHash('sha256').update(item, 'utf8').digest();
    const h1 = digest.readUInt32BE(0);
    // An odd h2 never repeats a position too early when m is a power of two.
    const h2 = (digest.readUInt32BE(4) | 1) >>> 0;
    const positions: number[] = [];
    for (let i = 0; i < this.hashes; i++) positions.push((h1 + i * h2) % this.bits);
    return positions;
  }
}
