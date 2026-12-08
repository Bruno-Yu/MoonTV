/**
 * Many modules read process.env at import time (STORAGE_TYPE constants,
 * config initialisation). Load a fresh copy of a module under a given env.
 */
export function withEnv<T>(
  env: Record<string, string | undefined>,
  load: () => T
): T {
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  let mod!: T;
  jest.isolateModules(() => {
    mod = load();
  });
  return mod;
}

/** Let fire-and-forget async work (e.g. config's DB load) settle. */
export async function flush(times = 5): Promise<void> {
  for (let i = 0; i < times; i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

const ENV_KEYS = [
  'NEXT_PUBLIC_STORAGE_TYPE',
  'PASSWORD',
  'USERNAME',
  'API_SECRET',
  'SESSION_SECRET',
  'NEXT_PUBLIC_ENABLE_REGISTER',
  'SITE_NAME',
  'DOCKER_ENV',
  'NEXT_PUBLIC_SEARCH_MAX_PAGE',
];

/** Snapshot the env keys tests touch and restore them after each test. */
export function restoreEnvAfterEach(): void {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of ENV_KEYS) saved[k] = process.env[k];
  });
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });
}
