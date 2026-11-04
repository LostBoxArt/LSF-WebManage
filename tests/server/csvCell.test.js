import { describe, expect, it } from 'vitest';
import { csvCell } from '../../src/server/api/routes/reports.js';

describe('csvCell', () => {
  it('quotes values and neutralises spreadsheet formulas', () => {
    expect(csvCell('alice')).toBe('"alice"');
    expect(csvCell('=SUM(A1)')).toBe('"\'=SUM(A1)"');
    expect(csvCell('+1')).toBe('"\'+1"');
    expect(csvCell('@cmd')).toBe('"\'@cmd"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });
});
