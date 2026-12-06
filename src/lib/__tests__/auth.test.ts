/**
 * @jest-environment node
 */
import { generateApiToken, getAuthInfoFromCookie } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';

import { encodeAuthCookie, hmacHex, request } from '@/test-utils/auth-cookie';
import { restoreEnvAfterEach } from '@/test-utils/env';

restoreEnvAfterEach();

describe('getAuthInfoFromCookie', () => {
  it('decodes the JSON auth cookie', () => {
    const data = { username: 'alice', signature: 'ab', timestamp: 1 };
    expect(
      getAuthInfoFromCookie(request('/x', { cookie: encodeAuthCookie(data) }))
    ).toEqual(data);
  });

  it('returns null when the cookie is missing or not JSON', () => {
    expect(getAuthInfoFromCookie(request('/x'))).toBeNull();
    expect(
      getAuthInfoFromCookie(request('/x', { cookie: 'not-json' }))
    ).toBeNull();
  });
});

describe('generateApiToken', () => {
  it('is empty when API_SECRET is not set (token check disabled)', async () => {
    delete process.env.API_SECRET;
    await expect(generateApiToken()).resolves.toBe('');
  });

  it('is HMAC-SHA256(current UTC minute, API_SECRET)', async () => {
    process.env.API_SECRET = 'test-secret';
    jest.spyOn(Date, 'now').mockReturnValue(60_000 * 12345 + 59_999);
    await expect(generateApiToken()).resolves.toBe(
      await hmacHex('12345', 'test-secret')
    );
    jest.restoreAllMocks();
  });
});

describe('checkRateLimit', () => {
  afterEach(() => jest.restoreAllMocks());

  it('allows `limit` calls per window, then reports seconds until reset', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const key = `k-${Math.random()}`;
    for (let i = 0; i < 3; i++) {
      expect(checkRateLimit(key, 3, 60_000)).toEqual({
        ok: true,
        retryAfter: 0,
      });
    }
    now.mockReturnValue(1_000_000 + 20_500);
    expect(checkRateLimit(key, 3, 60_000)).toEqual({
      ok: false,
      retryAfter: 40,
    });
  });

  it('starts a new window after the old one expires', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(5_000_000);
    const key = `k-${Math.random()}`;
    checkRateLimit(key, 1, 1_000);
    expect(checkRateLimit(key, 1, 1_000).ok).toBe(false);
    now.mockReturnValue(5_001_000);
    expect(checkRateLimit(key, 1, 1_000).ok).toBe(true);
  });

  it('counts keys independently', () => {
    const a = `a-${Math.random()}`;
    const b = `b-${Math.random()}`;
    checkRateLimit(a, 1, 60_000);
    expect(checkRateLimit(a, 1, 60_000).ok).toBe(false);
    expect(checkRateLimit(b, 1, 60_000).ok).toBe(true);
  });
});
