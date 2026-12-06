/**
 * Replace global fetch with a router over fixture responses.
 * Any URL no route matches rejects, so a test can never reach the network.
 */
export type FetchRoute = [
  (url: URL) => boolean,
  (url: URL, init?: RequestInit) => Response | Promise<Response>
];

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function textResponse(
  body: string,
  status = 200,
  contentType = 'text/html'
): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': contentType },
  });
}

export function stubFetch(routes: FetchRoute[]): jest.Mock {
  const mock = jest.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const raw =
        typeof input === 'string'
          ? input
          : input instanceof URL
          ? input.toString()
          : input.url;
      const url = new URL(raw);
      const route = routes.find(([match]) => match(url));
      if (!route) throw new Error(`Unstubbed fetch in test: ${raw}`);
      return route[1](url, init);
    }
  );
  global.fetch = mock as unknown as typeof fetch;
  return mock;
}

export const host =
  (hostname: string, pathPrefix = '') =>
  (url: URL) =>
    url.hostname === hostname && url.pathname.startsWith(pathPrefix);

/** Every TMDB search misses (no poster found). */
export const tmdbMiss: FetchRoute = [
  host('api.themoviedb.org'),
  () => jsonResponse({ results: [] }),
];
