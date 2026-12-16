import { defineConfig, devices } from '@playwright/test';
import { env } from './config/env';
import { STORAGE_STATE } from './tests/auth.setup.paths';

const isCI = !!process.env.CI;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  // A stray test.only must never silently shrink the CI run.
  forbidOnly: isCI,
  // 0 retries locally so flaky tests fail loudly; 2 in CI to absorb infra noise.
  retries: isCI ? 2 : 0,
  workers: isCI ? 2 : undefined,
  timeout: 30_000,
  expect: {
    timeout: 5_000,
    toHaveScreenshot: {
      // Absorbs anti-aliasing noise; a real layout change moves far more than 1% of the pixels.
      maxDiffPixelRatio: 0.01,
      animations: 'disabled',
      caret: 'hide',
    },
  },
  // One folder per spec, platform in the file name: Linux baselines (from CI) are committed,
  // local macOS/Windows ones are git-ignored.
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}-{platform}{ext}',
  // A screenshot with no baseline yet is saved instead of failing. CI flags new baselines and uploads them
  // as an artifact to review and commit; an existing baseline is always compared.
  updateSnapshots: 'missing',
  // In CI, the JSON report feeds mcp-qa-assistant, which turns it into a one-page HTML summary
  // with a release verdict (see the "Test-run summary" step in ci.yml).
  reporter: isCI
    ? [['github'], ['html', { open: 'never' }], ['json', { outputFile: 'reports/results.json' }], ['list']]
    : [['html', { open: 'never' }], ['list']],

  use: {
    baseURL: env.uiBaseUrl,
    // Sauce Demo exposes stable `data-test` hooks; map getByTestId() to them.
    testIdAttribute: 'data-test',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    {
      // Logs in once and saves the session; UI tests reuse it instead of logging in every time.
      name: 'setup',
      testDir: './tests',
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: 'chromium',
      testDir: './tests/ui',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], storageState: STORAGE_STATE },
    },
    // Cross-browser runs are opt-in (nightly in CI) to keep PR feedback fast.
    ...(process.env.CROSS_BROWSER
      ? [
          {
            name: 'firefox',
            testDir: './tests/ui',
            dependencies: ['setup'],
            use: { ...devices['Desktop Firefox'], storageState: STORAGE_STATE },
          },
          {
            name: 'webkit',
            testDir: './tests/ui',
            dependencies: ['setup'],
            use: { ...devices['Desktop Safari'], storageState: STORAGE_STATE },
          },
        ]
      : []),
    {
      // Visual regression: Chromium only, fixed viewport so baselines are comparable run to run.
      name: 'visual',
      testDir: './tests/visual',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 }, storageState: STORAGE_STATE },
    },
    {
      // Offline unit tests for test utilities and data files: no browser, no network.
      name: 'unit',
      testDir: './tests/unit',
    },
    {
      // API tests need no browser: they run on Playwright's request context only.
      name: 'api',
      testDir: './tests/api',
      use: {
        baseURL: env.apiBaseUrl,
        extraHTTPHeaders: { Accept: 'application/json' },
      },
    },
  ],
});
