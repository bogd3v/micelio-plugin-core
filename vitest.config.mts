import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts', 'packages/*/test/**/*.test.ts'],
    // A browser and an admin build: `npm run test:admin` (vitest.admin.config.mts).
    exclude: [...configDefaults.exclude, 'test/admin/**'],
    globalSetup: ['test/global-setup.ts'],
    // In the forks pool the worker exits once Strapi is destroyed and Vitest reports a crash.
    pool: 'threads',
    // Booting Strapi takes a few seconds, more on a cold CI runner.
    hookTimeout: 120_000,
    // Not the default 5 seconds: the suites that boot Strapi are slower still under coverage.
    testTimeout: 60_000,
    // The floor of `npm run test:coverage`: the lines and branches of the sources the suites cover, a
    // file no suite loads counting as uncovered; measured, rounded down. It only goes up (section 8 of
    // the standard). The admin's components count as uncovered: only `npm run test:admin` renders them.
    coverage: {
      provider: 'v8',
      reporter: ['text-summary'],
      // The suites run the server as the built bundle, so it is included for its coverage to be read.
      // Its source map (test/global-setup.ts) moves that coverage to the files it was built from, and
      // `excludeAfterRemap` then drops what is not a source.
      include: [
        'server/src/**',
        'admin/src/**',
        'contract/**',
        'packages/icons/src/**',
        'dist/server/index.js',
      ],
      excludeAfterRemap: true,
      thresholds: { lines: 55, branches: 51 },
    },
  },
})
