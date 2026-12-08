/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Load API route modules, middleware and config together in one fresh module
 * registry, under a given env and storage backend, the way one Edge isolate
 * would see them.
 */
import { TEST_SESSION_SECRET } from './auth-cookie';
import { flush, withEnv } from './env';
import { FakeRedis } from './fake-redis';
import { createSqliteD1, SqliteD1 } from './sqlite-d1';

export type Handler = (req: any) => Promise<Response>;
export type RouteModule = Record<'GET' | 'POST' | 'DELETE', Handler>;

export interface App {
  route(path: string): RouteModule;
  middleware: Handler;
  config: typeof import('@/lib/config');
  redis?: FakeRedis;
  d1?: SqliteD1;
}

export const ROUTES = [
  'search',
  'search/one',
  'search/resources',
  'detail',
  'douban',
  'image-proxy',
  'server-config',
  'login',
  'logout',
  'register',
  'auth/me',
  'favorites',
  'playrecords',
  'searchhistory',
  'migrate',
  'd1-health',
  'admin/config',
  'admin/reset',
  'admin/site',
  'admin/source',
  'admin/user',
  'admin/invites',
  'admin/logins',
  'invite',
  'account',
  'account/password',
];

/**
 * @param storage backend; for 'cloudflare-d1' the caller must route
 *   getRequestContext() to `app.d1` (see mockD1Context in the tests).
 */
export async function loadApp(
  storage: 'localstorage' | 'redis' | 'cloudflare-d1',
  env: Record<string, string | undefined> = {},
  hooks: { beforeLoad?: (app: Partial<App>) => void } = {}
): Promise<App> {
  const app: Partial<App> = {};
  if (storage === 'redis') {
    app.redis = new FakeRedis();
    (global as any).__MOONTV_REDIS_CLIENT__ = app.redis;
  }
  if (storage === 'cloudflare-d1') {
    app.d1 = await createSqliteD1();
  }
  hooks.beforeLoad?.(app);

  const modules = withEnv(
    {
      NEXT_PUBLIC_STORAGE_TYPE: storage,
      API_SECRET: undefined,
      SESSION_SECRET: TEST_SESSION_SECRET,
      ...env,
    },
    () => {
      const routes: Record<string, RouteModule> = {};
      for (const r of ROUTES) routes[r] = require(`@/app/api/${r}/route`);
      return {
        routes,
        middleware: require('@/middleware').middleware as Handler,
        config: require('@/lib/config'),
      };
    }
  );
  await flush();
  // like the first request of an isolate: load the stored admin config
  await modules.config.ensureConfigLoaded?.();

  return {
    ...app,
    middleware: modules.middleware,
    config: modules.config,
    route(path: string) {
      const m = modules.routes[path];
      if (!m) throw new Error(`unknown route ${path}`);
      return m;
    },
  } as App;
}

export function cleanupApp(): void {
  delete (global as any).__MOONTV_REDIS_CLIENT__;
}
