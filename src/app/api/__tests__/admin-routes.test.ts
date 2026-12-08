/**
 * @jest-environment node
 */
// Admin APIs change who can log in and which sources every search uses. The
// permission rules (owner > admin > user) and the effect of each action on
// the shared config — and on search — must survive the admin UI redesign.
import { App, cleanupApp, loadApp } from '@/test-utils/app';
import { request, userCookie } from '@/test-utils/auth-cookie';
import { restoreEnvAfterEach } from '@/test-utils/env';

jest.mock(
  '@cloudflare/next-on-pages',
  () => ({ getRequestContext: jest.fn() }),
  { virtual: true }
);

restoreEnvAfterEach();
beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  cleanupApp();
});

// Admin routes verify the session cookie themselves (not only the
// middleware), so callers need a properly signed one.
const as = (username: string) => userCookie(username);

let app: App;
beforeEach(async () => {
  app = await loadApp('redis', { USERNAME: 'boss', PASSWORD: 'site-secret' });
  const users = app.config.getConfig().UserConfig.Users;
  users.push(
    { username: 'ann', role: 'admin' },
    { username: 'adam', role: 'admin' },
    { username: 'uma', role: 'user' }
  );
  // admin writes re-read the stored config, so the setup must be stored
  app.redis!.strings.set(
    'admin:config',
    JSON.stringify(app.config.getConfig())
  );
});

const cfg = () => app.config.getConfig();
const saved = () => JSON.parse(app.redis!.strings.get('admin:config')!);

async function post(path: string, user: string | undefined, body: unknown) {
  const res = await app.route(path).POST(
    request(`/api/${path}`, {
      method: 'POST',
      cookie: user ? await as(user) : undefined,
      body,
    })
  );
  return { status: res.status, body: await res.json(), res };
}

describe('localstorage mode', () => {
  it('admin APIs are unavailable', async () => {
    const local = await loadApp('localstorage');
    for (const path of ['admin/site', 'admin/source', 'admin/user']) {
      const res = await local
        .route(path)
        .POST(request(`/api/${path}`, { cookie: await as('boss'), body: {} }));
      expect(res.status).toBe(400);
    }
    {
      const res = await local.route('admin/reset').POST(
        request('/api/admin/reset', {
          method: 'POST',
          cookie: await as('boss'),
        })
      );
      expect(res.status).toBe(400);
    }
    for (const path of ['admin/config']) {
      const res = await local
        .route(path)
        .GET(request(`/api/${path}`, { cookie: await as('boss') }));
      expect(res.status).toBe(400);
    }
  });
});

describe('GET /api/admin/config', () => {
  const get = async (user?: string) => {
    const res = await app.route('admin/config').GET(
      request('/api/admin/config', {
        cookie: user ? await as(user) : undefined,
      })
    );
    return { status: res.status, body: await res.json(), res };
  };

  it('returns the config with the caller role to owner and admins, uncached', async () => {
    const owner = await get('boss');
    expect(owner.status).toBe(200);
    expect(owner.body.Role).toBe('owner');
    expect(owner.body.Config.SourceConfig).toHaveLength(
      cfg().SourceConfig.length
    );
    expect(owner.res.headers.get('Cache-Control')).toBe('no-store');
    expect((await get('ann')).body.Role).toBe('admin');
  });

  it('refuses users and anonymous callers', async () => {
    expect((await get('uma')).status).toBe(401);
    expect((await get('stranger')).status).toBe(401);
    expect((await get()).status).toBe(401);
  });
});

describe('POST /api/admin/site', () => {
  const site = {
    SiteName: 'MoonTV',
    Announcement: 'hi',
    SearchDownstreamMaxPage: 3,
    SiteInterfaceCacheTime: 600,
    SearchResultDefaultAggregate: false,
  };

  it('owner and admins update and persist the site settings', async () => {
    expect((await post('admin/site', 'ann', site)).status).toBe(200);
    expect(cfg().SiteConfig).toEqual(site);
    expect(saved().SiteConfig).toEqual(site);
    expect(app.config.getCacheTime()).toBe(600);
  });

  it('validates field types and refuses plain users', async () => {
    expect(
      (
        await post('admin/site', 'boss', {
          ...site,
          SearchDownstreamMaxPage: '3',
        })
      ).status
    ).toBe(400);
    expect((await post('admin/site', 'uma', site)).status).toBe(401);
    expect((await post('admin/site', undefined, site)).status).toBe(401);
    expect(cfg().SiteConfig.SiteName).toBe('MoonTV');
  });
});

describe('POST /api/admin/source', () => {
  const keys = () => cfg().SourceConfig.map((s) => s.key);

  it('adds a custom source, which search then uses, and deletes it', async () => {
    const add = await post('admin/source', 'ann', {
      action: 'add',
      key: 'mine',
      name: 'Mine',
      api: 'https://mine.example.test/api.php/provide/vod',
    });
    expect(add.status).toBe(200);
    expect(app.config.getAvailableApiSites().map((s) => s.key)).toContain(
      'mine'
    );
    expect(
      saved().SourceConfig.find((s: any) => s.key === 'mine')
    ).toMatchObject({ from: 'custom', disabled: false });

    expect(
      (await post('admin/source', 'boss', { action: 'delete', key: 'mine' }))
        .status
    ).toBe(200);
    expect(keys()).not.toContain('mine');
  });

  it('disables and re-enables a source for search', async () => {
    const key = keys()[0];
    await post('admin/source', 'boss', { action: 'disable', key });
    expect(app.config.getAvailableApiSites().map((s) => s.key)).not.toContain(
      key
    );
    expect(saved().SourceConfig[0].disabled).toBe(true);
    await post('admin/source', 'boss', { action: 'enable', key });
    expect(app.config.getAvailableApiSites().map((s) => s.key)).toContain(key);
  });

  it('sorts by the given order and keeps unlisted sources in their old order', async () => {
    const before = keys();
    await post('admin/source', 'boss', {
      action: 'sort',
      order: [before[2], 'unknown', before[0]],
    });
    expect(keys()).toEqual([
      before[2],
      before[0],
      ...before.filter((k) => k !== before[0] && k !== before[2]),
    ]);
  });

  it.each([
    [{ action: 'add', key: 'x', name: 'X' }, 400, '缺少必要参数'],
    [{ action: 'delete' }, 400, '缺少 key 参数'],
    [{ action: 'disable', key: 'nope' }, 404, '源不存在'],
    [{ action: 'enable', key: 'nope' }, 404, '源不存在'],
    [{ action: 'sort', order: 'x' }, 400, '排序列表格式错误'],
    [{ action: 'explode' }, 400, '参数格式错误'],
  ])('%j → %i', async (body, status, error) => {
    const res = await post('admin/source', 'boss', body);
    expect(res.status).toBe(status);
    expect(res.body.error).toBe(error);
  });

  it('refuses to add a duplicate key or delete a config.json source', async () => {
    const key = keys()[0];
    expect(
      (
        await post('admin/source', 'boss', {
          action: 'add',
          key,
          name: 'n',
          api: 'a',
        })
      ).body.error
    ).toBe('该源已存在');
    expect(
      (await post('admin/source', 'boss', { action: 'delete', key })).body.error
    ).toBe('该源不可删除');
  });

  it('refuses plain users', async () => {
    expect(
      (await post('admin/source', 'uma', { action: 'disable', key: keys()[0] }))
        .status
    ).toBe(401);
    expect(cfg().SourceConfig[0].disabled).toBe(false);
  });
});

describe('POST /api/admin/user', () => {
  const user = (name: string) =>
    cfg().UserConfig.Users.find((u) => u.username === name);

  it('adds a user who can then log in', async () => {
    const res = await post('admin/user', 'ann', {
      action: 'add',
      targetUsername: 'neo',
      targetPassword: 'pw',
    });
    expect(res.status).toBe(200);
    expect(user('neo')).toEqual({ username: 'neo', role: 'user' });
    const login = await app.route('login').POST(
      request('/api/login', {
        method: 'POST',
        body: { username: 'neo', password: 'pw' },
      })
    );
    expect(login.status).toBe(200);
  });

  it('bans and unbans; a banned user cannot log in', async () => {
    await post('admin/user', 'boss', {
      action: 'add',
      targetUsername: 'neo',
      targetPassword: 'pw',
    });
    await post('admin/user', 'ann', { action: 'ban', targetUsername: 'neo' });
    expect(user('neo')?.banned).toBe(true);
    expect(
      saved().UserConfig.Users.find((u: any) => u.username === 'neo').banned
    ).toBe(true);
    const login = () =>
      app.route('login').POST(
        request('/api/login', {
          method: 'POST',
          body: { username: 'neo', password: 'pw' },
        })
      );
    expect((await login()).status).toBe(401);

    await post('admin/user', 'ann', { action: 'unban', targetUsername: 'neo' });
    expect((await login()).status).toBe(200);
  });

  it('only the owner can promote, demote, ban or unban admins', async () => {
    for (const action of ['ban', 'unban', 'cancelAdmin']) {
      expect(
        (await post('admin/user', 'ann', { action, targetUsername: 'adam' }))
          .status
      ).toBe(403);
    }
    expect(
      (
        await post('admin/user', 'ann', {
          action: 'setAdmin',
          targetUsername: 'uma',
        })
      ).status
    ).toBe(403);

    await post('admin/user', 'boss', {
      action: 'setAdmin',
      targetUsername: 'uma',
    });
    expect(user('uma')?.role).toBe('admin');
    await post('admin/user', 'boss', {
      action: 'cancelAdmin',
      targetUsername: 'adam',
    });
    expect(user('adam')?.role).toBe('user');
    await post('admin/user', 'boss', { action: 'ban', targetUsername: 'ann' });
    expect(user('ann')?.banned).toBe(true);
  });

  it('protects the owner and the caller themselves', async () => {
    cfg().UserConfig.Users.unshift({ username: 'boss', role: 'owner' });
    expect(
      (
        await post('admin/user', 'ann', {
          action: 'ban',
          targetUsername: 'boss',
        })
      ).body.error
    ).toBe('无法操作站长');
    expect(
      (
        await post('admin/user', 'ann', {
          action: 'ban',
          targetUsername: 'ann',
        })
      ).body.error
    ).toBe('无法对自己进行此操作');
  });

  it('toggles open registration', async () => {
    await post('admin/user', 'ann', {
      action: 'setAllowRegister',
      allowRegister: true,
    });
    expect(cfg().UserConfig.AllowRegister).toBe(true);
    expect(saved().UserConfig.AllowRegister).toBe(true);
    expect(
      (
        await post('admin/user', 'ann', {
          action: 'setAllowRegister',
          allowRegister: 'yes',
        })
      ).status
    ).toBe(400);
  });

  it.each([
    [{ action: 'nuke', targetUsername: 'uma' }, 400, '参数格式错误'],
    [{ action: 'ban' }, 400, '缺少目标用户名'],
    [{ action: 'ban', targetUsername: 'ghost' }, 404, '目标用户不存在'],
    [{ action: 'unban', targetUsername: 'ghost' }, 404, '目标用户不存在'],
    [{ action: 'setAdmin', targetUsername: 'ghost' }, 404, '目标用户不存在'],
    [{ action: 'cancelAdmin', targetUsername: 'ghost' }, 404, '目标用户不存在'],
    [{ action: 'setAdmin', targetUsername: 'ann' }, 400, '该用户已是管理员'],
    [
      { action: 'cancelAdmin', targetUsername: 'uma' },
      400,
      '目标用户不是管理员',
    ],
    [
      { action: 'add', targetUsername: 'uma', targetPassword: 'p' },
      400,
      '用户已存在',
    ],
    [{ action: 'add', targetUsername: 'neo' }, 400, '缺少目标用户密码'],
  ])('%j → %i %s', async (body, status, error) => {
    const res = await post('admin/user', 'boss', body);
    expect([res.status, res.body.error]).toEqual([status, error]);
  });

  it('refuses plain users', async () => {
    expect(
      (
        await post('admin/user', 'uma', {
          action: 'ban',
          targetUsername: 'adam',
        })
      ).status
    ).toBe(403); // signed in, not allowed
  });
});

describe('POST /api/admin/reset', () => {
  const reset = async (user: string) =>
    app
      .route('admin/reset')
      .POST(
        request('/api/admin/reset', { method: 'POST', cookie: await as(user) })
      );

  it('is not reachable with GET (destructive)', () => {
    expect(app.route('admin/reset').GET).toBeUndefined();
  });

  it('only the owner can reset; reset restores config.json defaults', async () => {
    cfg().SourceConfig[0].disabled = true;
    expect((await reset('ann')).status).toBe(403);
    expect(cfg().SourceConfig[0].disabled).toBe(true);

    const res = await reset('boss');
    expect(res.status).toBe(200);
    expect(cfg().SourceConfig.some((s) => s.disabled)).toBe(false);
    expect(saved().SourceConfig.some((s: any) => s.disabled)).toBe(false);
  });
});

describe('storage failures', () => {
  it('are reported as 500 by admin writes', async () => {
    app.redis!.set = async () => {
      throw new Error('READONLY');
    };
    const res = await post('admin/source', 'boss', {
      action: 'disable',
      key: cfg().SourceConfig[0].key,
    });
    expect(res.status).toBe(500);
    expect(res.body.details).toBe('READONLY');
  });
});
