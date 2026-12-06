// Browser-side helpers (jsdom). The auth cookie is HttpOnly, so the client
// learns who is logged in only through /api/auth/me.
import { apiFetch, getApiToken, setApiToken } from '@/lib/api-token';
import { getAuthInfoFromBrowserCookie } from '@/lib/auth';

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
  setApiToken('');
});

describe('getAuthInfoFromBrowserCookie', () => {
  it('returns the /api/auth/me body', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ authenticated: true, username: 'a', role: 'user' }),
    });
    await expect(getAuthInfoFromBrowserCookie()).resolves.toEqual({
      authenticated: true,
      username: 'a',
      role: 'user',
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/me');
  });

  it('returns null on HTTP error or network failure', async () => {
    fetchMock.mockResolvedValue({ ok: false });
    await expect(getAuthInfoFromBrowserCookie()).resolves.toBeNull();
    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(getAuthInfoFromBrowserCookie()).resolves.toBeNull();
  });
});

describe('apiFetch', () => {
  it('sends X-API-Token once a token is set, and keeps caller headers', async () => {
    setApiToken('tok');
    expect(getApiToken()).toBe('tok');
    await apiFetch('/api/search?q=x', { headers: { A: '1' } });
    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('X-API-Token')).toBe('tok');
    expect(headers.get('A')).toBe('1');
  });

  it('passes the request through untouched without a token', async () => {
    const init = { method: 'GET' };
    await apiFetch('/api/search?q=x', init);
    expect(fetchMock).toHaveBeenCalledWith('/api/search?q=x', init);
  });
});
