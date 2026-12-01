import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { z } from 'zod';

/**
 * Minimal CSV support for data-driven tests.
 *
 * - First non-comment line is the header; each row becomes an object keyed by it.
 * - Fields may be quoted ("a, b"), with "" as an escaped quote; quoted fields can't span lines.
 * - Blank lines and lines starting with # are ignored, so data files can document themselves.
 *
 * Rows are validated with a zod schema: a typo in a data file fails with the file and line number
 * instead of producing a confusing test failure later.
 */

export class CsvError extends Error {}

/** Splits one CSV line into fields. */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === ',') {
      fields.push(field);
      field = '';
    } else {
      field += ch;
    }
  }
  if (quoted) throw new CsvError('unclosed quote');
  fields.push(field);
  return fields;
}

export interface CsvRow {
  /** 1-based line number in the file, for error messages and test titles. */
  line: number;
  values: Record<string, string>;
}

export function parseCsv(content: string, source = 'CSV'): CsvRow[] {
  // Strip a UTF-8 byte-order mark (Excel adds one when saving as CSV).
  const lines = content.replace(/^\uFEFF/, '') /* strip a UTF-8 BOM */.split(/\r?\n/);
  let header: string[] | undefined;
  const rows: CsvRow[] = [];

  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) return;

    let fields: string[];
    try {
      fields = parseCsvLine(raw);
    } catch (e) {
      throw new CsvError(`${source}:${lineNo}: ${(e as Error).message}`);
    }

    if (!header) {
      header = fields.map((h) => h.trim());
      const duplicate = header.find((h, i) => header!.indexOf(h) !== i);
      if (duplicate) throw new CsvError(`${source}:${lineNo}: duplicate column "${duplicate}"`);
      return;
    }
    if (fields.length !== header.length) {
      throw new CsvError(`${source}:${lineNo}: expected ${header.length} fields (${header.join(', ')}), found ${fields.length}`);
    }
    rows.push({ line: lineNo, values: Object.fromEntries(header.map((h, i) => [h, fields[i]!.trim()])) });
  });

  if (!header) throw new CsvError(`${source}: no header row`);
  if (!rows.length) throw new CsvError(`${source}: no data rows`);
  return rows;
}

/** Parses and validates every row; each result keeps its line number. */
export function parseCsvAs<S extends z.ZodType>(content: string, schema: S, source = 'CSV'): Array<z.output<S> & { line: number }> {
  return parseCsv(content, source).map(({ line, values }) => {
    const result = schema.safeParse(values);
    if (!result.success) {
      const problems = result.error.issues.map((i) => `${i.path.join('.') || 'row'}: ${i.message}`).join('; ');
      throw new CsvError(`${source}:${line}: ${problems}`);
    }
    return { ...(result.data as object), line } as z.output<S> & { line: number };
  });
}

/** Loads a file from test-data/ at test-collection time (tests are generated from its rows). */
export function loadCsv<S extends z.ZodType>(fileName: string, schema: S): Array<z.output<S> & { line: number }> {
  const path = resolve(__dirname, '..', 'test-data', fileName);
  return parseCsvAs(readFileSync(path, 'utf8'), schema, `test-data/${fileName}`);
}
