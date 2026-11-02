import { describe, expect, it } from 'vitest';
import { LogService } from '../../src/server/services/log.service.js';

describe('LogService.parseLogEntries', () => {
  it('parses pipe-delimited entries and returns newest first', () => {
    const service = new LogService();
    const logData = [
      '2026-02-10T10:00:00.000Z | node001 | open_hosts | admin | SUCCESS - opened',
      '2026-02-10T10:01:00.000Z | node002 | close_hosts | admin | ERROR - failed'
    ].join('\n');

    const parsed = service.parseLogEntries(logData, 50);

    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({
      timestamp: '2026-02-10T10:01:00.000Z',
      user: 'admin',
      action: 'close_hosts',
      host: 'node002',
      result: 'ERROR - failed'
    });
    expect(parsed[1].host).toBe('node001');
  });

  it('parses legacy bracket log format', () => {
    const service = new LogService();
    const logData = [
      '2026-02-10 10:00:00 - [node003] [monitor_host] [ops] [SUCCESS - started]',
      '2026-02-10 10:05:00 - [SERVER] [tower_callback] [tower-system] [SUCCESS - callback processed]'
    ].join('\n');

    const parsed = service.parseLogEntries(logData, 10);

    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      host: 'SERVER',
      action: 'tower_callback',
      user: 'tower-system'
    });
    expect(parsed[1]).toMatchObject({
      host: 'node003',
      action: 'monitor_host',
      user: 'ops'
    });
  });

  it('skips malformed lines', () => {
    const service = new LogService();
    const logData = [
      'garbage line',
      '2026-02-10T10:00:00.000Z | node004 | open_hosts | admin | SUCCESS - opened'
    ].join('\n');

    const parsed = service.parseLogEntries(logData, 10);

    expect(parsed).toHaveLength(1);
    expect(parsed[0].host).toBe('node004');
  });
});
