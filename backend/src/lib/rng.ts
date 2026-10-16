import crypto from 'node:crypto';

/**
 * Verifiable draw randomness.
 *
 * A 256-bit seed is produced by the OS CSPRNG (crypto.randomBytes) on the server at
 * execution time. The order is then derived deterministically from the seed using an
 * HMAC-SHA256 counter stream and unbiased rejection sampling. After the draw the seed
 * is published, so anyone holding the participant snapshot can recompute the result
 * and check it against the stored verification reference.
 */
export class SeededStream {
  private counter = 0;
  private buf = Buffer.alloc(0);
  constructor(private seed: Buffer) {}

  private nextBytes(n: number): Buffer {
    while (this.buf.length < n) {
      const block = crypto.createHmac('sha256', this.seed).update(`jam3iyati-draw:${this.counter++}`).digest();
      this.buf = Buffer.concat([this.buf, block]);
    }
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }

  /** Uniform integer in [0, bound). */
  uniform(bound: number): number {
    if (!Number.isInteger(bound) || bound <= 0 || bound > 2 ** 32) throw new Error('bad bound');
    const range = 2 ** 32;
    const limit = range - (range % bound);
    for (;;) {
      const v = this.nextBytes(4).readUInt32BE(0);
      if (v < limit) return v % bound;
    }
  }
}

export function newSeed(): Buffer {
  return crypto.randomBytes(32);
}

/** Fisher–Yates shuffle driven by the seeded stream. Returns a new array. */
export function seededShuffle<T>(items: readonly T[], seed: Buffer): T[] {
  const a = items.slice();
  const s = new SeededStream(seed);
  for (let i = a.length - 1; i > 0; i--) {
    const j = s.uniform(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function seededPick<T>(items: readonly T[], seed: Buffer): T {
  if (items.length === 0) throw new Error('empty');
  return items[new SeededStream(seed).uniform(items.length)];
}

export function verificationRef(sessionId: string, snapshotHash: string, seedHex: string, resultSlotIds: string[]) {
  return crypto.createHash('sha256').update([sessionId, snapshotHash, seedHex, resultSlotIds.join(',')].join('|')).digest('hex');
}
