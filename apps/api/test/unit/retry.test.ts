import { describe, expect, it, vi } from 'vitest';
import { retryTransient, TransientConflictError } from '../../src/core/db/retry.js';

const pgError = (code: string) => Object.assign(new Error(code), { code });
const noSleep = { sleep: async () => {}, random: () => 0 };

describe('retryTransient (plan §10.4)', () => {
  it('returns the first successful result without retrying', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    await expect(retryTransient(fn, noSleep)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it.each(['40P01', '40001'])('retries %s up to 3 attempts in total', async (code) => {
    const fn = vi.fn().mockRejectedValueOnce(pgError(code)).mockRejectedValueOnce(pgError(code)).mockResolvedValue('ok');
    await expect(retryTransient(fn, noSleep)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('gives up after 3 deadlocks with TransientConflictError', async () => {
    const fn = vi.fn().mockRejectedValue(pgError('40P01'));
    await expect(retryTransient(fn, noSleep)).rejects.toBeInstanceOf(TransientConflictError);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('retries a lock timeout (55P03) only once', async () => {
    const fn = vi.fn().mockRejectedValue(pgError('55P03'));
    await expect(retryTransient(fn, noSleep)).rejects.toMatchObject({ sqlState: '55P03' });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('does not retry other errors', async () => {
    const err = pgError('23505');
    const fn = vi.fn().mockRejectedValue(err);
    await expect(retryTransient(fn, noSleep)).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('backs off exponentially with jitter', async () => {
    const sleeps: number[] = [];
    const fn = vi.fn().mockRejectedValueOnce(pgError('40001')).mockRejectedValueOnce(pgError('40001')).mockResolvedValue(1);
    await retryTransient(fn, { sleep: async (ms) => void sleeps.push(ms), random: () => 0.5 });
    expect(sleeps).toEqual([25 + 12, 50 + 12]);
  });
});
