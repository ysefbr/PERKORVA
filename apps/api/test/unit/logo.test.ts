import { describe, expect, it } from 'vitest';
import { logoUrlFor, sniffImageMime } from '../../src/modules/tenants/logo.js';

describe('tenant logo helpers', () => {
  it('sniffs PNG, JPEG, and WebP from magic bytes and rejects unknown/SVG payloads', () => {
    expect(sniffImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe('image/png');
    expect(sniffImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('image/jpeg');
    expect(sniffImageMime(Buffer.from('RIFF\x00\x00\x00\x00WEBP'))).toBe('image/webp');
    expect(sniffImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImageMime(Buffer.from('tiny'))).toBeNull();
  });

  it('builds versioned logo URLs only when logoKey is set', () => {
    expect(logoUrlFor({}, 't1')).toBeNull();
    expect(logoUrlFor({ logoKey: 'logos/t1/logo', logoVersion: 3 }, 't1')).toBe('/api/v1/public/logo/t1?v=3');
  });
});
