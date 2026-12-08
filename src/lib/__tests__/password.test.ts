/**
 * @jest-environment node
 */
// Stored passwords must survive a database leak: salted, slow (PBKDF2), with
// the parameters stored so they can be raised later, and legacy hashes only
// accepted to upgrade them.
import { hmacHex } from '@/test-utils/auth-cookie';

import {
  constantTimeEqual,
  constantTimeEqualStr,
  hashPassword,
  isLegacyHash,
  PBKDF2_ITERATIONS,
  randomToken,
  sha256Hex,
  verifyPassword,
} from '../password';

describe('hashPassword / verifyPassword', () => {
  it('uses PBKDF2-SHA256 at the Workers maximum of 100,000 iterations', async () => {
    expect(PBKDF2_ITERATIONS).toBe(100_000);
    const h = await hashPassword('correct horse');
    expect(h).toMatch(/^pbkdf2-sha256\$100000\$[\w-]{22}\$[\w-]{43}$/);
    expect(await verifyPassword('correct horse', h)).toEqual({
      ok: true,
      needsRehash: false,
    });
    expect((await verifyPassword('correct hors', h)).ok).toBe(false);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });

  it('asks for a rehash when the stored iteration count is below the current one', async () => {
    const weak = await hashPassword('pw', 1000);
    expect(await verifyPassword('pw', weak)).toEqual({
      ok: true,
      needsRehash: true,
    });
    expect(await verifyPassword('nope', weak)).toEqual({
      ok: false,
      needsRehash: false,
    });
  });

  it('accepts a legacy HMAC(password, password) hash only to upgrade it', async () => {
    const legacy = await hmacHex('old', 'old');
    expect(isLegacyHash(legacy)).toBe(true);
    expect(await verifyPassword('old', legacy)).toEqual({
      ok: true,
      needsRehash: true,
    });
    expect(await verifyPassword('other', legacy)).toEqual({
      ok: false,
      needsRehash: false,
    });
  });

  it('rejects malformed stored values instead of throwing', async () => {
    for (const bad of [
      '',
      'plain',
      'pbkdf2-sha256$x$a$b',
      'md5$1$a$b',
      'pbkdf2-sha256$0$a$b',
      'pbkdf2-sha256$10$!!$!!',
    ]) {
      expect((await verifyPassword('x', bad)).ok).toBe(false);
    }
    expect((await verifyPassword('x', undefined as unknown as string)).ok).toBe(
      false
    );
  });
});

describe('constant-time comparison', () => {
  it('compares content and length', () => {
    expect(
      constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))
    ).toBe(true);
    expect(
      constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))
    ).toBe(false);
    expect(
      constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 0]))
    ).toBe(false);
    expect(constantTimeEqualStr('密碼', '密碼')).toBe(true);
    expect(constantTimeEqualStr('abc', 'abd')).toBe(false);
    expect(constantTimeEqualStr('', 'a')).toBe(false);
  });
});

describe('tokens', () => {
  it('are 256-bit URL-safe and hash to SHA-256 hex', async () => {
    const t = randomToken();
    expect(t).toMatch(/^[\w-]{43}$/);
    expect(randomToken()).not.toBe(t);
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });
});
