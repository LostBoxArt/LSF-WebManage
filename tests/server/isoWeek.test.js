import { describe, expect, it } from 'vitest';
import { getIsoWeekString, getWeekRange } from '../../src/server/utils/isoWeek.js';

describe('isoWeek', () => {
  it('returns ISO week strings, including week-years that differ from the calendar year', () => {
    const cases = [
      ['2026-01-15T12:00:00', '2026-W03'],
      ['2026-01-01T12:00:00', '2026-W01'],
      ['2021-01-01T12:00:00', '2020-W53'],
      ['2024-12-30T12:00:00', '2025-W01'],
      ['2024-12-29T12:00:00', '2024-W52']
    ];

    for (const [iso, expected] of cases) {
      expect(getIsoWeekString(new Date(iso))).toBe(expected);
    }
  });

  it('spans Monday 00:00 to Sunday 23:59:59.999', () => {
    const { startDate, endDate } = getWeekRange(new Date('2026-01-14T15:30:00'));

    expect(startDate.getDay()).toBe(1);
    expect(startDate.getDate()).toBe(12);
    expect(startDate.getHours()).toBe(0);

    expect(endDate.getDay()).toBe(0);
    expect(endDate.getDate()).toBe(18);
    expect(endDate.getHours()).toBe(23);
    expect(endDate.getMinutes()).toBe(59);
  });
});
