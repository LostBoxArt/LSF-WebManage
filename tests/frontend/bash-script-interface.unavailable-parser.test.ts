// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { parseUnavailableHostsOutput } from '../../src/utils/parseUnavailableHostsOutput';

describe('parseUnavailableHostsOutput', () => {
  it('returns empty array for sentinel no-data output', () => {
    const output = 'No unavailable hosts found.';
    expect(parseUnavailableHostsOutput(output)).toEqual([]);
  });

  it('parses unavailable and unreach host rows', () => {
    const output = [
      'node001 unavail 16 8 0 0.00%',
      'node002 unreach 16 0 0 0.00%'
    ].join('\n');

    expect(parseUnavailableHostsOutput(output)).toEqual([
      { hostname: 'node001', status: 'unavail' },
      { hostname: 'node002', status: 'unreach' }
    ]);
  });

  it('ignores headers and non-host noise lines', () => {
    const output = [
      'HOST_NAME STATUS JL/U MAX NJOBS RUN SSUSP USUSP RSV',
      'Some diagnostic line that is not a host row',
      'node003 unavail 16 1 1 6.25%'
    ].join('\n');

    expect(parseUnavailableHostsOutput(output)).toEqual([
      { hostname: 'node003', status: 'unavail' }
    ]);
  });
});
