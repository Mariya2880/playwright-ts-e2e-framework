import { test, expect } from '../../fixtures/test';
import { buildCustomer } from '../../utils/testData';
import { orderTotals } from '../../utils/dataSets';

/**
 * Data-driven pricing checks: one test per row of test-data/order-totals.csv.
 * The expected amounts are worked out independently of the app, so a wrong price, a wrong tax rate
 * or a rounding change fails the test. Adding a scenario means adding a line to the CSV, not code.
 */
test.describe('Order totals (data-driven)', { tag: ['@regression', '@data-driven'] }, () => {
  for (const row of orderTotals()) {
    test(`${row.scenario} (order-totals.csv:${row.line})`, async ({
      inventoryPage,
      cartPage,
      checkoutInfoPage,
      checkoutOverviewPage,
    }) => {
      await inventoryPage.goto();
      for (const item of row.items) {
        await inventoryPage.addToCart(item);
      }
      await inventoryPage.expectCartCount(row.items.length);

      await cartPage.goto();
      await cartPage.checkoutButton.click();
      await checkoutInfoPage.submit(buildCustomer());
      await checkoutOverviewPage.expectLoaded();

      await expect(checkoutOverviewPage.items).toHaveCount(row.items.length);
      expect(await checkoutOverviewPage.summary()).toEqual({
        subtotal: row.item_total,
        tax: row.tax,
        total: row.total,
      });
    });
  }
});
