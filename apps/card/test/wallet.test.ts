import { describe, expect, it } from 'vitest';
import { walletPlatform } from '../src/lib/device.js';

/** C-06: a wallet button only appears on a matching device (§18.1). */
describe('walletPlatform', () => {
  it('recognises iPhone, iPad (desktop-class Safari with touch) and Android; everything else gets no button', () => {
    expect(walletPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', 5)).toBe('ios');
    expect(walletPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15', 5)).toBe('ios');
    expect(walletPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15', 0)).toBe('other');
    expect(walletPlatform('Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36', 5)).toBe('android');
    expect(walletPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', 0)).toBe('other');
  });
});
