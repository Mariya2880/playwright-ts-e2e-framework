# Test Strategy

## 1. Scope

| System under test | Type | Purpose |
| --- | --- | --- |
| [Sauce Demo](https://www.saucedemo.com) | Web UI | E-commerce flows: login, catalogue, cart, checkout |
| [Restful-Booker](https://restful-booker.herokuapp.com) | REST API | Booking CRUD, authentication and authorisation |

**Out of scope:** stress and soak testing (the API is a shared public demo; a small performance baseline is in scope, see section 6), mobile viewports, payment providers (Sauce Demo has none), and back-end data stores (no access).

## 2. Risk-based priorities

Effort follows business risk: where a defect would cost money or trust, coverage is deepest.

| Area | Risk if broken | Priority | Coverage |
| --- | --- | --- | --- |
| Checkout and price calculation | Wrong charges, lost orders | **High** | Validation table, cancel flows, totals recalculated independently |
| Authentication and session | Locked-out customers, unauthorised access | **High** | Valid, locked, invalid inputs, auth guard, logout |
| API authorisation | Data changed by unauthenticated callers | **High** | 403 on PUT, PATCH and DELETE with no, empty or forged tokens, plus side-effect checks |
| API contract | Consumers break on a renamed, missing or retyped field | Medium | Every response validated against a strict schema; self-tests prove drift is caught |
| Cart state | Lost items, wrong badge count | Medium | Add/remove, reload persistence, cross-page consistency |
| Catalogue and sorting | Poor UX, mis-sold items | Medium | All 4 sort orders, list vs details consistency |
| Accessibility | Excluded users, legal exposure | Medium | WCAG 2.1 AA scan of key pages (report mode) |
| Visual layout | Broken or misaligned UI that functional checks miss | Medium | Screenshot comparison of key pages and components against reviewed baselines |

## 3. Test levels: what is tested where

The rule is **test at the lowest level that can catch the bug**.

- **Performance tests** (`perf/`, k6): response time and error rate of the booking lifecycle under light, steady load. A baseline that flags a slow or failing endpoint, not a capacity test.
- **Unit tests** (`tests/unit`): the test framework's own helpers and data files (CSV loader, schemas). Milliseconds, no browser, no network.
- **API tests** (`tests/api`): business rules, authorisation and response contracts. Fast, stable, no browser.
- **UI tests** (`tests/ui`): behaviour only a user can see: navigation, validation messages, state across pages.
- **One end-to-end journey**: login → sort → cart → checkout → confirmation, as the critical-path smoke test.
- **Visual tests** (`tests/visual`): layout and styling that functional assertions can't see. Kept few and component-level where possible, because screenshots are the most expensive tests to maintain.
- **Known-defect tests**: correct behaviour described and marked `test.fail()`, linked to GitHub issues.

## 4. Test design techniques

- **Equivalence partitioning:** one test per class of invalid login and checkout input, driven from a data table (checkout inputs from `test-data/checkout-customer.csv`, including umlauts and international postcodes).
- **Boundary values and rounding:** `test-data/order-totals.csv` covers the cheapest and most expensive item, tax amounts that round up, equal prices and the whole catalogue, with expected amounts calculated by hand.
- **State transitions:** logged out → logged in → logged out; booking created → updated → patched → deleted → 404.
- **Oracle independence:** expected sort orders and the end-to-end total are *calculated* from page data; the data-driven totals use fixed values worked out outside the app, so a wrong list price is caught too. Nothing is copied from the app.
- **Negative and security testing:** every write endpoint is checked with no, empty and forged credentials.
- **Contract testing:** responses must match a strict schema (no missing, extra or retyped fields). The schema checks are themselves tested against deliberately broken payloads, so a too-loose schema can't pass silently.

## 5. Test data

- Generated per run with `@faker-js/faker`, so there are no shared, stale fixtures.
- Scenario data that people should be able to read and extend (price combinations, form inputs) lives in CSV files under `test-data/`. Every row is validated against a schema when it loads, and the data files have their own offline tests (`tests/unit`).
- API tests create their own booking through a fixture and delete it afterwards. No test depends on another.
- Demo credentials are public and overridable via `.env` (see `.env.example`).

## 6. Execution and CI

| Trigger | What runs | Browsers |
| --- | --- | --- |
| Pull request / push to `main` | Lint, typecheck, unit, UI, visual and API tests | Chromium |
| Nightly (03:00 UTC) and manual | Full UI regression | Firefox, WebKit |
| Weekly (Monday 04:30 UTC) and manual | k6 API performance baseline: 2 virtual users for 1 minute; fails if more than 1% of requests fail, fewer than 99% of checks pass, or reads exceed p95 400 ms / p99 800 ms or writes exceed p95 500 ms / p99 1 s | n/a |
| Pull request touching `perf/` | k6 script validation only (no load) | n/a |

- `forbidOnly` and 2 retries in CI, 0 retries locally.
- Infrastructure is kept separate from test results: browsers are cached, and system packages and browser downloads are installed by one script (`.github/scripts/install-playwright.sh`) with a per-attempt time limit, up to 3 attempts and an explicit "runner or network problem" message. A red run should mean a product or test problem, not a stalled download.
- Reporting: besides the Playwright HTML report, every CI run publishes a one-page summary built by mcp-qa-assistant from the JSON report: a release verdict (a failing @smoke/@e2e test means "not release-ready"), failures sorted by severity, and flaky and skipped tests, plus what changed since the last successful run on `main` (new failures, newly flaky, fixed). It appears on the job page and as the `qa-summary` artifact; each run keeps its results as the `qa-results` artifact for 30 days so the next run can compare.
- Dependencies: Dependabot opens weekly update PRs for npm packages and GitHub Actions. Playwright updates come as their own PR: new browser builds can change rendering, so visual results are reviewed (and baselines regenerated if the change is expected) before merging. Updates that are known not to work are held back in `dependabot.yml` with the reason next to the rule: TypeScript 7 (not yet supported by typescript-eslint) and `@types/node` above the Node major that CI runs.
- Node.js 22 (maintained LTS) in all CI jobs.
- Traces on first retry, screenshots and video on failure, HTML report as an artifact.
- Tags: `@smoke`, `@regression`, `@e2e`, `@security`, `@a11y`, `@known-bug`, `@contract`, `@visual`, `@data-driven`, `@unit`. Run a tier with `npx playwright test --grep @smoke`.

### Performance baseline

Thresholds come from measurement, not guesses. First run against the live API (9 Dec 2026, 2 virtual users, 1 minute):

| Requests | Failed | Checks passed | Median | p95 | Max |
| --- | --- | --- | --- | --- | --- |
| 365 | 0% | 100% | 83 ms | 88 ms | 89 ms |

The limits allow about 5x the measured p95 because the API is a shared demo host: normal variation passes, a real slowdown fails. p99 limits catch a slow tail that p95 hides. If weekly runs drift towards the limits, the baseline is reviewed rather than the limits quietly raised.

## 7. Flakiness policy

- No hard waits (blocked by `eslint-plugin-playwright`); only web-first assertions.
- A flaky test is a bug in the test: fix the cause, don't add retries.
- Example: `ProductDetailsPage.expectLoaded()` waits for an element that only exists on the details page, because the SPA updates the URL before the DOM.

## 8. Exit criteria for merging

- Lint, typecheck and all tests green on the PR
- New behaviour has tests at the appropriate level
- No new `test.only`, hard waits or `force: true`
