// eslint-disable-next-line @typescript-eslint/no-var-requires
const nextJest = require('next/jest');

const createJestConfig = nextJest({
  // Provide the path to your Next.js app to load next.config.js and .env files in your test environment
  dir: './',
});

// Add any custom config to be passed to Jest
const customJestConfig = {
  // Add more setup options before each test is run
  setupFiles: ['<rootDir>/jest.polyfills.js'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],

  // if using TypeScript with a baseUrl set to the root directory then you need the below for alias' to work
  moduleDirectories: ['node_modules', '<rootDir>/'],

  testEnvironment: 'jest-environment-jsdom',

  // `next build` output contains a copy of package.json (Haste name clash).
  modulePathIgnorePatterns: ['<rootDir>/.next/'],

  // Route tests load every API route in a fresh module registry. With a cold
  // transform cache and coverage on (always the case in CI) the first load in
  // a suite can take several seconds.
  testTimeout: 30000,

  /**
   * Absolute imports and Module Path Aliases
   */
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^~/(.*)$': '<rootDir>/public/$1',
    '^.+\\.(svg)$': '<rootDir>/src/__mocks__/svg.tsx',
    // Jest 27 ignores package "exports"; point at the CommonJS build.
    '^opencc-js/cn2t$': '<rootDir>/node_modules/opencc-js/dist/umd/cn2t.js',
    '^opencc-js/t2cn$': '<rootDir>/node_modules/opencc-js/dist/umd/t2cn.js',
    // Workers-only package; tests mock getRequestContext() where D1 is needed.
    '^@cloudflare/next-on-pages$':
      '<rootDir>/src/test-utils/next-on-pages-stub.ts',
  },

  // Coverage targets the logic a UI redesign must not break: server/shared
  // libraries, API routes and the auth middleware. React pages/components are
  // intentionally excluded (they are being replaced).
  collectCoverageFrom: [
    'src/lib/**/*.ts',
    'src/app/api/**/*.ts',
    'src/middleware.ts',
    'src/app/search/zh-converter.ts',
    '!src/lib/runtime.ts', // generated from config.json
    '!src/lib/types.ts', // type declarations only
    '!src/lib/admin.types.ts', // type declarations only
    '!src/lib/tv-bridge.ts', // Android TV WebView bridge (UI layer)
    '!src/lib/cron.ts', // node-cron bootstrap, Docker/Node only
    '!src/**/__tests__/**',
  ],
  coverageReporters: ['text', 'text-summary', 'json-summary', 'lcov'],
  // Floor just under the level reached when the baseline was added
  // (2026-12-06: 93% statements, 87% branches, 97% functions, 95% lines).
  // Raise it as coverage grows; do not lower it to make a change pass.
  coverageThreshold: {
    global: { statements: 90, branches: 84, functions: 95, lines: 92 },
  },
};

// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async
module.exports = createJestConfig(customJestConfig);
