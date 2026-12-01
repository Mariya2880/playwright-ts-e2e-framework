import { test, expect } from '@playwright/test';
import { z } from 'zod';
import { CsvError, parseCsv, parseCsvAs, parseCsvLine } from '../../utils/csv';
import { CheckoutCustomerRow, OrderTotalsRow, checkoutCustomers, orderTotals } from '../../utils/dataSets';

/** Offline checks for the CSV loader and the data files: a broken data file should fail here, clearly. */
test.describe('CSV loader', { tag: '@unit' }, () => {
  test('splits fields, honouring quotes and escaped quotes', () => {
    expect(parseCsvLine('a,"b, c","say ""hi""",')).toEqual(['a', 'b, c', 'say "hi"', '']);
    expect(parseCsvLine("O'Brien,10115")).toEqual(["O'Brien", '10115']);
  });

  test('rejects an unclosed quote', () => {
    expect(() => parseCsvLine('"open,field')).toThrow('unclosed quote');
  });

  test('skips comments and blank lines and keeps real line numbers', () => {
    const rows = parseCsv('# comment\n\nname,age\r\nAnna,30\n\n# another\nBen,41\n');
    expect(rows).toEqual([
      { line: 4, values: { name: 'Anna', age: '30' } },
      { line: 7, values: { name: 'Ben', age: '41' } },
    ]);
  });

  test('names the file and line of a malformed row', () => {
    expect(() => parseCsv('name,age\nAnna\n', 'people.csv')).toThrow('people.csv:2: expected 2 fields (name, age), found 1');
    expect(() => parseCsv('name,name\nA,B', 'x.csv')).toThrow('duplicate column "name"');
    expect(() => parseCsv('# only a comment\nname,age\n', 'x.csv')).toThrow(CsvError);
  });

  test('validates and converts rows with a schema', () => {
    const rows = parseCsvAs('name,age\nAnna,30', z.object({ name: z.string(), age: z.coerce.number() }));
    expect(rows).toEqual([{ name: 'Anna', age: 30, line: 2 }]);
  });
});

test.describe('Test data files', { tag: '@unit' }, () => {
  test('order-totals.csv is valid and covers the whole catalogue', () => {
    const rows = orderTotals();
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(new Set(rows.flatMap((r) => r.items)).size).toBe(6);
  });

  test('order rows reject a total that does not add up', () => {
    const csv = 'scenario,items,item_total,tax,total\ntypo,Sauce Labs Onesie,7.99,0.64,8.36';
    expect(() => parseCsvAs(csv, OrderTotalsRow, 'order-totals.csv')).toThrow('order-totals.csv:2: total: total must equal item_total + tax');
  });

  test('order rows reject amounts that are not in cents', () => {
    const csv = 'scenario,items,item_total,tax,total\nbad,Sauce Labs Onesie,7.999,0.64,8.639';
    expect(() => parseCsvAs(csv, OrderTotalsRow)).toThrow('item_total');
  });

  test('checkout-customer.csv has both accepted and rejected inputs', () => {
    const rows = checkoutCustomers();
    expect(rows.some((r) => r.expected.kind === 'overview')).toBe(true);
    expect(rows.some((r) => r.expected.kind === 'error')).toBe(true);
    const quoted = rows.find((r) => r.lastName.includes(','));
    expect(quoted).toMatchObject({ firstName: 'José María', lastName: 'Núñez, García' });
  });

  test('customer rows turn "expected" into an outcome', () => {
    const [row] = parseCsvAs('scenario,firstName,lastName,postalCode,expected\nx,,,,First Name is required', CheckoutCustomerRow);
    expect(row!.expected).toEqual({ kind: 'error', message: 'First Name is required' });
  });
});
