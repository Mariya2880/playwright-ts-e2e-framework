import { existsSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../../fixtures/test';
import { loginAs } from '../../utils/session';
import { users } from '../../utils/users';
import { env } from '../../config/env';

/**
 * Visual regression: pixel comparison against baselines committed in tests/visual/__screenshots__.
 * Baselines are generated on Linux in CI (fonts render differently per OS), so local macOS/Windows
 * runs write their own platform baselines, which are git-ignored.
 * Animations are disabled and the caret hidden globally (playwright.config.ts).
 */

/** Screenshots must not race product images that are still loading. */
async function waitForImages(page: Page): Promise<void> {
  await expect
    .poll(() => page.locator('img').evaluateAll((imgs) => imgs.every((img) => (img as HTMLImageElement).complete)))
    .toBe(true);
}

test.describe('Visual regression: logged out', { tag: '@visual' }, () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('login page', async ({ page, loginPage }) => {
    await loginPage.goto();
    await expect(page).toHaveScreenshot('login.png');
  });

  test('login error state', async ({ page, loginPage }) => {
    await loginPage.goto();
    await loginPage.login(users.lockedOut, env.uiPassword);
    await loginPage.expectError('locked out');

    // Component-level: only the form, so a change elsewhere on the page can't fail this test.
    await expect(page.locator('form')).toHaveScreenshot('login-error-form.png');
  });
});

test.describe('Visual regression: shop', { tag: '@visual' }, () => {
  test('product card', async ({ page, inventoryPage }) => {
    await inventoryPage.goto();
    await inventoryPage.expectLoaded();
    await waitForImages(page);

    await expect(inventoryPage.items.first()).toHaveScreenshot('product-card.png');
  });

  test('cart with two items', async ({ page, inventoryPage, cartPage }) => {
    await inventoryPage.goto();
    await inventoryPage.addToCart('Sauce Labs Backpack');
    await inventoryPage.addToCart('Sauce Labs Bike Light');
    await cartPage.goto();
    await cartPage.expectLoaded();

    await expect(page).toHaveScreenshot('cart-two-items.png');
  });
});

/**
 * Serial on purpose: the second test compares visual_user's page against the baseline the first test
 * owns. Sauce Demo's visual_user ships with deliberate layout defects, so that comparison must fail:
 * proof that the visual check catches real regressions, not just that screenshots get taken.
 */
test.describe('Visual regression: product list', { tag: '@visual' }, () => {
  test.describe.configure({ mode: 'serial' });

  test('product list (standard_user)', async ({ page, inventoryPage }) => {
    await inventoryPage.goto();
    await inventoryPage.expectLoaded();
    await waitForImages(page);

    await expect(page).toHaveScreenshot('product-list.png', { fullPage: true });
  });

  test('product list matches for visual_user', { tag: '@known-bug' }, async ({ page, loginPage, inventoryPage }) => {
    test.info().annotations.push({ type: 'issue', description: 'BUG: visual_user sees misaligned elements and a wrong product image' });
    test.fail(true, 'Known defect: visual_user renders the product list differently from the approved baseline');
    // Never let this user's broken page become the baseline.
    // eslint-disable-next-line playwright/no-skipped-test -- conditional guard, not a disabled test
    test.skip(
      !existsSync(test.info().snapshotPath('product-list.png', { kind: 'screenshot' })),
      'Needs the standard_user baseline first',
    );

    await page.context().clearCookies();
    await loginAs(loginPage, inventoryPage, 'visual');
    await waitForImages(page);

    await expect(page).toHaveScreenshot('product-list.png', { fullPage: true });
  });
});
