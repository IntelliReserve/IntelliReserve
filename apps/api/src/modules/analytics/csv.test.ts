import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv.js';

describe('CSV encoding', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
  });
  it('neutralises spreadsheet formulas', () => {
    for (const v of ['=1+1', '+SUM(A1)', '-2+3', '@cmd']) expect(csvCell(v).startsWith("'") || csvCell(v).startsWith(`"'`)).toBe(true);
  });
  it('renders empty values and rows with CRLF', () => {
    expect(csvCell(null)).toBe('');
    expect(toCsv(['a', 'b'], [[1, undefined]])).toBe('a,b\r\n1,\r\n');
  });
});
