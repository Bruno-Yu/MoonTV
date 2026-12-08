import { shortUserAgent } from '../account-format';

it('names browser and OS for the login history', () => {
  expect(
    shortUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
    )
  ).toBe('Chrome · macOS');
  expect(
    shortUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
    )
  ).toBe('Safari · iOS');
  expect(
    shortUserAgent('Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Edg/131.0')
  ).toBe('Edge · Windows');
  expect(shortUserAgent('')).toBe('未知裝置');
  expect(shortUserAgent('curl/8.0')).toBe('curl/8.0');
});
