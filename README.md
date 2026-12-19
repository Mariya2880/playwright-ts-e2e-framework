# Playwright + TypeScript E2E Framework

[![CI](https://github.com/Mariya2880/playwright-ts-e2e-framework/actions/workflows/ci.yml/badge.svg)](https://github.com/Mariya2880/playwright-ts-e2e-framework/actions/workflows/ci.yml)
[![Performance](https://github.com/Mariya2880/playwright-ts-e2e-framework/actions/workflows/performance.yml/badge.svg)](https://github.com/Mariya2880/playwright-ts-e2e-framework/actions/workflows/performance.yml)
![k6](https://img.shields.io/badge/k6-7D64FF?logo=k6&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)

UI, API and performance test automation built with **Playwright**, **k6** and **TypeScript**, structured the way I'd set it up for a product team: page objects behind fixtures, tests at the right level, generated data, and a CI pipeline that gates every pull request.

| System under test | Covered |
| --- | --- |
| [Sauce Demo](https://www.saucedemo.com) (web UI) | Login, products and sorting, product details, cart, 3-step checkout, full purchase journey, accessibility, visual regression |
| [Restful-Booker](https://restful-booker.herokuapp.com) (REST API) | Auth, booking CRUD lifecycle, filtering, 404s, authorisation enforcement, response contracts, **performance (k6)** |

📄 **[Test strategy](docs/TEST-STRATEGY.md)**: scope, risk-based priorities, test levels, data and CI tiers.

## Highlights

- **Fixtures, not boilerplate.** Page objects and API clients are injected into tests, so specs read as behaviour.
- **Log in once.** A setup project saves the session (`storageState`) and UI tests reuse it. Login itself is tested separately.
- **Independent oracles.** Sort orders and checkout totals (subtotal + 8% tax) are *calculated* by the test, not copied from the app.
- **API contract checks.** Every response is validated against a strict `zod` schema with a custom `toMatchSchema` matcher, so a missing, renamed, extra or wrongly typed field fails with the exact path. The client's TypeScript types are derived from the same schemas.
- **Security checks on the API.** Write calls with no, empty or forged tokens must return 403, and the test re-reads the data to prove nothing changed.
- **Accessibility.** axe-core scans key pages against WCAG 2.1 AA.
- **Run summary from my own tooling.** Every CI run feeds its JSON report into [mcp-qa-assistant](https://github.com/Mariya2880/mcp-qa-assistant), my MCP server and CLI for QA. It writes a release verdict and counts to the job page and a one-page HTML summary (failures sorted by severity, flaky and skipped tests) as the `qa-summary` artifact, readable by people who never open the Playwright report. Each run is also compared with the last successful run on `main`: new failures, newly flaky tests and fixed tests are listed, because "what changed?" is the question a release meeting actually asks.
- **Performance testing with k6.** A TypeScript k6 script runs the booking lifecycle (create, read, update, delete) with pass/fail thresholds on error rate, checks and p95/p99 response time per endpoint type, set from a measured baseline (p95 88 ms on the first run). It runs weekly and on demand in its own workflow, writes a results table to the job page, and keeps the load deliberately small because the API is a shared public demo.
- **Data-driven tests from CSV. Checkout totals for product combinations and customer-form inputs live in `test-data/*.csv`; each row becomes its own test, named with its file and line. Rows are validated with `zod` when they load, so a typo in a data file fails clearly instead of as a confusing UI failure.
- **Visual regression.** Screenshot comparison of key pages and components against Linux baselines generated in CI. A `visual_user` test proves the check catches real layout defects.
- **Known bugs documented in code.** Defects are captured as `test.fail()` tests linked to GitHub issues.
- **Tiered, resilient CI.** Chromium UI and API tests on every PR; Firefox and WebKit regression nightly. Browsers are cached, and both the system packages and the browser downloads go through one install script with a time limit per attempt and up to 3 attempts, so a stalled apt mirror or download fails within minutes and is reported as an infrastructure problem, not a test failure. Dependabot proposes weekly updates, with Playwright in its own PR because new browser builds can change screenshots.
- **Flake prevention.** ESLint blocks hard waits, `test.only` and `force: true`; traces are captured on retry.

## Architecture

```mermaid
flowchart LR
    subgraph Specs
      UI[tests/ui/*.spec.ts]
      API[tests/api/*.spec.ts]
      SETUP[tests/auth.setup.ts]
    end
    subgraph Framework
      FX[fixtures/<br/>test.ts · api.ts]
      PO[pages/<br/>Page Objects]
      CL[api/<br/>BookingClient]
      UT[utils/<br/>data builders · users]
      CFG[config/env.ts]
    end
    UI --> FX
    API --> FX
    FX --> PO
    FX --> CL
    UI --> UT
    API --> UT
    SETUP -- storageState --> UI
    PO --> SD[(Sauce Demo)]
    CL --> RB[(Restful-Booker)]
    CFG --> FX
```

```
├── .github/workflows/ci.yml   # Lint → tests on PR; cross-browser nightly
├── api/                       # Typed API clients + response schemas
├── config/env.ts              # Environment config (TEST_ENV)
├── docs/TEST-STRATEGY.md
├── fixtures/                  # Page object + API fixtures
├── pages/                     # Page Object Model, one class per page
├── perf/                      # k6 performance test (TypeScript)
├── test-data/                 # CSV data sets for data-driven tests
├── tests/
│   ├── auth.setup.ts          # Logs in once, saves session
│   ├── api/                   # API tests (no browser)
│   ├── visual/                # Screenshot comparison + baselines
│   ├── unit/                  # Offline tests for the CSV loader and data files
│   └── ui/                    # Browser tests
└── utils/                     # Faker builders, CSV loader, test users, helpers
```

## Running locally

```bash
npm ci
npx playwright install --with-deps chromium
npm test                                   # UI (Chromium) + API
npx playwright test --grep @smoke          # critical path only
npx playwright test --project=api          # API only
npx playwright test --grep @contract       # contract-check self-tests (offline)
npm run test:visual                        # visual regression only
npm run test:perf                          # k6 performance test (needs k6 installed)
npx playwright test --grep @data-driven    # CSV-driven tests only
CROSS_BROWSER=1 npx playwright test        # + Firefox and WebKit
npm run report                             # open the HTML report
```

## Key design decisions

| Decision | Why |
| --- | --- |
| Retries 0 locally, 2 in CI | Flaky tests fail loudly during development |
| `trace: on-first-retry` | Every CI failure comes with a Trace Viewer recording |
| Time limits and retries for every install step | A stalled browser download once used up the whole 30-minute nightly job, and later a stalled apt install blocked a merge build. Both now fail within minutes with a clear "runner problem" message, apt gets per-connection timeouts and a dpkg clean-up between attempts, and the browser cache makes downloads rare |
| Locators: role → placeholder → `data-test` | Resilient to styling changes, mirrors how users find elements |
| Separate `api` project | API tests skip browser start-up and run in parallel with UI tests |
| Self-cleaning API fixture | Each test owns its data on a shared public API |
| Visual baselines from CI, per platform | Fonts render differently on macOS and Linux; comparing against CI-made Linux baselines avoids false failures, and local baselines are git-ignored |
| Component screenshots where possible | A product card or form fails only when *it* changes, not when something elsewhere on the page does |
| Performance in its own workflow, weekly | Response times on a shared host vary; a slow week should show as a performance result, not a red functional nightly. PRs that touch the script only validate it, so no load is sent per pull request |
| Small load, thresholds, cleanup | 2 virtual users with think time, abort early if writes start failing, and every created booking is deleted: a baseline that catches regressions without straining someone else's server |
| Expected totals stored in CSV, worked out by hand | A test that recomputes the total from the page's own prices can't catch a wrong price; a fixed expected value can. Adding a scenario is one CSV line, and testers who don't write code can review or extend the data |
| Compare with the last green `main` run | A failure count says little on its own; "2 new failures since yesterday" is actionable. Each run stores its results as an artifact for the next one, and the step falls back to a plain summary when no earlier results exist |
| Run summary from a pinned version of my own tool | The pipeline clones mcp-qa-assistant at a fixed commit, so a change there can't alter this CI unnoticed; the step can't fail the build, because reporting must never break testing |
| Strict response schemas | Catches contract drift that `toMatchObject` lets through (extra fields, numbers as strings); types come from the schemas, so they can't drift either |
| Wait for page-specific elements | Sauce Demo is a SPA where the URL changes before the DOM |

## Visual regression workflow

1. A new `toHaveScreenshot()` has no baseline yet, so it is **saved, not compared** (`updateSnapshots: 'missing'`).
2. CI marks the run with a *New visual baselines* warning and uploads them as the `visual-baselines` artifact.
3. Review the images, then commit them to `tests/visual/__screenshots__/`. From then on, every run compares against them; a difference over 1% of pixels fails the test, and the HTML report shows expected, actual and a diff.
4. For an **intended** UI change, delete the affected baseline and push: CI generates the new one for review.

## What I'd add next

- Enforce accessibility: fail on any violation not in a reviewed known-issues list
- Sharding across CI machines with merged reports as the suite grows
- Publishing the HTML report to GitHub Pages

## Author

**Mariya Tony Konikkara**, QA Automation Engineer, Berlin · [LinkedIn](https://www.linkedin.com/in/mariya-tony-konikkara)
