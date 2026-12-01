import { z } from 'zod';
import { loadCsv } from './csv';

/** Row schemas for the files in test-data/. A wrong value fails at load time with file:line. */

const money = z.coerce.number().nonnegative().multipleOf(0.01, 'must be an amount in cents, e.g. 12.30');

export const OrderTotalsRow = z
  .object({
    scenario: z.string().min(1),
    items: z
      .string()
      .min(1)
      .transform((s) => s.split(';').map((item) => item.trim()).filter(Boolean)),
    item_total: money,
    tax: money,
    total: money,
  })
  // Sanity check on the data itself: a typo in an expected value should fail here, not in the app.
  .refine((r) => Math.round((r.item_total + r.tax) * 100) === Math.round(r.total * 100), {
    message: 'total must equal item_total + tax',
    path: ['total'],
  });

export const CheckoutCustomerRow = z.object({
  scenario: z.string().min(1),
  firstName: z.string(),
  lastName: z.string(),
  postalCode: z.string(),
  expected: z
    .string()
    .min(1)
    .transform((e) => (e === 'overview' ? ({ kind: 'overview' } as const) : ({ kind: 'error', message: e } as const))),
});

export const orderTotals = () => loadCsv('order-totals.csv', OrderTotalsRow);
export const checkoutCustomers = () => loadCsv('checkout-customer.csv', CheckoutCustomerRow);
