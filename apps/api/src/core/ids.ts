import { randomBytes } from 'node:crypto';

/**
 * UUIDv7 (RFC 9562): 48-bit Unix-ms timestamp + 74 random bits. Time-ordered ids keep B-tree inserts
 * local (plan §7.1). Ids are MONOTONIC within this process (RFC 9562 §6.2 method 2): inside the same
 * millisecond (or if the clock steps back) the 74-bit field is incremented instead of redrawn, so
 * rows written in one transaction — which share created_at — sort by id in creation order (ledger
 * entries, audit rows, rewards).
 */
const RAND_BITS = 74n;
const RAND_MAX = (1n << RAND_BITS) - 1n;
let lastMs = -1;
let lastRand = 0n;

function random74(): bigint {
  const b = randomBytes(10); // 80 bits, keep 74; leave headroom so increments rarely overflow
  let v = 0n;
  for (const x of b) v = (v << 8n) | BigInt(x);
  return (v & RAND_MAX) >> 4n;
}

export function uuidv7(now: number = Date.now()): string {
  let ms = now;
  let rand: bigint;
  if (ms > lastMs) {
    rand = random74();
  } else {
    ms = lastMs;
    rand = lastRand + 1n + (random74() & 0xffffn);
    if (rand > RAND_MAX) {
      ms = lastMs + 1; // counter exhausted: borrow the next millisecond
      rand = random74();
    }
  }
  lastMs = ms;
  lastRand = rand;
  const randA = Number(rand >> 62n); // 12 bits
  const randB = rand & ((1n << 62n) - 1n); // 62 bits
  const hex =
    ms.toString(16).padStart(12, '0') +
    (0x7000 | randA).toString(16).padStart(4, '0') +
    (0x8000000000000000n | randB).toString(16).padStart(16, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
