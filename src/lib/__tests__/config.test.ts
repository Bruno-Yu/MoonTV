/**
 * @jest-environment node
 */
// config.json is the list of video sources every search fans out to. These
// tests pin how it becomes the runtime source list, how admin edits stored
// in the database are merged with it, and the site defaults.
import fs from 'fs';
import path from 'path';

import runtimeConfig from '@/lib/runtime';

import { flush, restoreEnvAfterEach, withEnv } from '@/test-utils/env';
import { FakeRedis } from '@/test-utils/fake-redis';

jest.mock(
  '@cloudflare/next-on-pages',
  () => ({ getRequestContext: jest.fn() }),
  { virtual: true }
);

type ConfigModule = typeof import('@/lib/config');

const configJson = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'config.json'), 'utf-8')
) as {
  cache_time: number;
  api_site: Record<string, { api: string; name: string; detail?: string }>;
};
const fileSources = Object.entries(configJson.api_site).map(([key, s]) => ({
  key,
  name: s.name,
  api: s.api,
  detail: s.detail,
}));

restoreEnvAfterEach();
beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  delete (global as any).__MOONTV_REDIS_CLIENT__;
});

const load = (env: Record<string, string | undefined> = {}) =>
  withEnv(
    { NEXT_PUBLIC_STORAGE_TYPE: undefined, DOCKER_ENV: undefined, ...env },
    () => require('@/lib/config') as ConfigModule
  );

describe('generated runtime config', () => {
  it('matches config.json (run `pnpm gen:runtime` after editing config.json)', () => {
    expect(JSON.parse(JSON.stringify(runtimeConfig))).toEqual(configJson);
  });

  it('every source has a key, name and http(s) API URL', () => {
    expect(fileSources.length).toBeGreaterThan(0);
    for (const s of fileSources) {
      expect(s.key).toMatch(/^[\w-]+$/);
      expect(s.name).toBeTruthy();
      expect(s.api).toMatch(/^https?:\/\//);
    }
  });
});

describe('localstorage mode', () => {
  it('exposes every config.json source, in file order', () => {
    const { getAvailableApiSites } = load();
    expect(getAvailableApiSites()).toEqual(fileSources);
  });

  it('skips disabled sources', () => {
    const { getAvailableApiSites, getConfig } = load();
    getConfig().SourceConfig[0].disabled = true;

    const keys = getAvailableApiSites().map((s) => s.key);

    expect(keys).not.toContain(fileSources[0].key);
    expect(keys).toHaveLength(fileSources.length - 1);
  });

  it('uses cache_time from config.json and 7200 when unset', () => {
    const { getCacheTime, getConfig } = load();
    expect(getCacheTime()).toBe(configJson.cache_time);
    getConfig().SiteConfig.SiteInterfaceCacheTime = 0;
    expect(getCacheTime()).toBe(7200);
  });

  it('reads site settings from env with defaults', () => {
    const d = load({
      SITE_NAME: undefined,
      NEXT_PUBLIC_ENABLE_REGISTER: undefined,
      NEXT_PUBLIC_SEARCH_MAX_PAGE: undefined,
    }).getConfig();
    expect(d.SiteConfig.SiteName).toBe('MoonTV');
    expect(d.SiteConfig.SearchDownstreamMaxPage).toBe(5);
    expect(d.SiteConfig.SearchResultDefaultAggregate).toBe(true);
    expect(d.UserConfig).toEqual({ AllowRegister: false, Users: [] });

    const c = load({
      SITE_NAME: 'MyTV',
      NEXT_PUBLIC_ENABLE_REGISTER: 'true',
      NEXT_PUBLIC_SEARCH_MAX_PAGE: '2',
    }).getConfig();
    expect(c.SiteConfig.SiteName).toBe('MyTV');
    expect(c.SiteConfig.SearchDownstreamMaxPage).toBe(2);
    expect(c.UserConfig.AllowRegister).toBe(true);
  });

  // Docker images let users mount their own config.json; with DOCKER_ENV
  // the file on disk must win over the config compiled into the build.
  it('reads config.json from disk at runtime when DOCKER_ENV=true', () => {
    const onDisk = {
      cache_time: 60,
      api_site: { mounted: { api: 'https://m.test/api', name: 'Mounted' } },
    };
    const realRead = fs.readFileSync;
    const read = jest
      .spyOn(fs, 'readFileSync')
      .mockImplementation(((file: fs.PathOrFileDescriptor, ...rest: any[]) =>
        String(file) === path.join(process.cwd(), 'config.json')
          ? JSON.stringify(onDisk)
          : (realRead as any)(file, ...rest)) as typeof fs.readFileSync);

    const docker = load({ DOCKER_ENV: 'true' });
    expect(docker.getAvailableApiSites()).toEqual([
      {
        key: 'mounted',
        name: 'Mounted',
        api: 'https://m.test/api',
        detail: undefined,
      },
    ]);
    expect(docker.getCacheTime()).toBe(60);

    // without DOCKER_ENV the built-in runtime config is used, not the disk
    read.mockClear();
    expect(load({ DOCKER_ENV: undefined }).getAvailableApiSites()).toEqual(
      fileSources
    );
    expect(read).not.toHaveBeenCalledWith(
      path.join(process.cwd(), 'config.json'),
      expect.anything()
    );
  });
});

describe('database mode (Redis)', () => {
  const owner = 'boss';

  function redisWith(adminConfig?: unknown, users: string[] = []) {
    const r = new FakeRedis();
    if (adminConfig) r.strings.set('admin:config', JSON.stringify(adminConfig));
    for (const u of users) r.strings.set(`u:${u}:pwd`, 'x');
    (global as any).__MOONTV_REDIS_CLIENT__ = r;
    return r;
  }

  it('first start: builds the admin config from config.json and users, owner first, without writing it', async () => {
    const r = redisWith(undefined, ['alice', owner]);
    const { getConfig, ensureConfigLoaded } = load({
      NEXT_PUBLIC_STORAGE_TYPE: 'redis',
      USERNAME: owner,
    });
    await flush();
    // nothing is read at module load (Workers forbid I/O there)
    expect(getConfig().UserConfig.Users).toEqual([]);
    await ensureConfigLoaded();

    const cfg = getConfig();
    expect(cfg.UserConfig.Users).toEqual([
      { username: owner, role: 'owner' },
      { username: 'alice', role: 'user' },
    ]);
    expect(cfg.SourceConfig.map((s) => s.key)).toEqual(
      fileSources.map((s) => s.key)
    );
    expect(cfg.SourceConfig.every((s) => s.from === 'config')).toBe(true);
    // reading never writes admin_config; only admin saves do
    expect(r.strings.get('admin:config')).toBeUndefined();
  });

  it('existing config: keeps admin edits, adds new file sources, marks unknown sources custom, adds new users', async () => {
    const [first, ...rest] = fileSources;
    redisWith(
      {
        SiteConfig: { SiteName: 'Edited', SiteInterfaceCacheTime: 60 },
        UserConfig: {
          AllowRegister: true,
          Users: [
            { username: 'alice', role: 'admin' },
            { username: owner, role: 'user' },
          ],
        },
        SourceConfig: [
          { ...first, from: 'config', disabled: true },
          {
            key: 'mine',
            name: 'Mine',
            api: 'https://m.test',
            from: 'config',
            disabled: false,
          },
        ],
      },
      ['alice', 'bob']
    );
    const {
      getConfig,
      getAvailableApiSites,
      getCacheTime,
      ensureConfigLoaded,
    } = load({
      NEXT_PUBLIC_STORAGE_TYPE: 'redis',
      USERNAME: owner,
    });
    await ensureConfigLoaded();

    const cfg = getConfig();
    expect(cfg.SiteConfig.SiteName).toBe('Edited');
    expect(getCacheTime()).toBe(60);
    expect(cfg.UserConfig.Users).toEqual([
      { username: owner, role: 'owner' },
      { username: 'alice', role: 'admin' },
      { username: 'bob', role: 'user' },
    ]);
    expect(cfg.SourceConfig.find((s) => s.key === 'mine')?.from).toBe('custom');
    // disabled stays disabled; sources missing from the DB are appended
    expect(getAvailableApiSites().map((s) => s.key)).toEqual([
      'mine',
      ...rest.map((s) => s.key),
    ]);
  });

  it('serves file defaults before the database load finishes', () => {
    redisWith();
    const { getAvailableApiSites } = load({
      NEXT_PUBLIC_STORAGE_TYPE: 'redis',
    });
    expect(getAvailableApiSites()).toEqual(fileSources);
  });

  it('resetConfig drops custom sources and admin edits and persists defaults', async () => {
    const r = redisWith(undefined, ['alice']);
    const { getConfig, resetConfig } = load({
      NEXT_PUBLIC_STORAGE_TYPE: 'redis',
      USERNAME: owner,
      SITE_NAME: undefined,
    });
    await flush();
    getConfig().SiteConfig.SiteName = 'Edited';
    getConfig().SourceConfig.push({
      key: 'mine',
      name: 'Mine',
      api: 'https://m.test',
      from: 'custom',
      disabled: false,
    });
    getConfig().SourceConfig[0].disabled = true;

    await resetConfig();

    const cfg = getConfig();
    expect(cfg.SiteConfig.SiteName).toBe('MoonTV');
    expect(cfg.SourceConfig.map((s) => s.key)).toEqual(
      fileSources.map((s) => s.key)
    );
    expect(cfg.SourceConfig.some((s) => s.disabled)).toBe(false);
    expect(cfg.UserConfig.Users[0]).toEqual({ username: owner, role: 'owner' });
    expect(
      JSON.parse(r.strings.get('admin:config') as string).SiteConfig.SiteName
    ).toBe('MoonTV');
  });
});
