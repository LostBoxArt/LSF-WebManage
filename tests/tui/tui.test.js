import { createRequire } from 'module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { expandHostRanges } = require('../../TUI/src/executor.js');
const { formatOutput } = require('../../TUI/src/formatter.js');

describe('TUI helpers', () => {
  it('expands zero-padded host ranges', () => {
    expect(expandHostRanges('node[01-03]')).toEqual(['node01', 'node02', 'node03']);
    expect(expandHostRanges('gpu[7-9]')).toEqual(['gpu7', 'gpu8', 'gpu9']);
  });

  it('leaves plain host names untouched', () => {
    expect(expandHostRanges('node042')).toEqual(['node042']);
    expect(expandHostRanges('node[9-3]')).toEqual(['node[9-3]']);
  });

  it('formats array payloads instead of printing "No output"', () => {
    const rendered = formatOutput([{ hostname: 'node001' }], 'json');
    expect(rendered).toContain('node001');
    expect(formatOutput([{ hostname: 'node001' }], 'text')).not.toBe('No output');
  });
});
