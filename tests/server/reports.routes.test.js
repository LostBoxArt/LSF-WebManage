import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const weeklyUserReport = {
  type: 'weekly',
  period: '2026-W06',
  generatedAt: '2026-02-10T10:00:00.000Z',
  summary: {
    totalJobsProcessed: 100
  },
  topUsers: [
    {
      rank: 1,
      username: 'alice',
      lab: 'Dept A',
      totalJobs: 30,
      runningJobs: 10,
      pendingJobs: 20,
      avgJobs: 5,
      activityScore: 88,
      samples: 6,
      percentOfTotal: 30
    }
  ],
  topLabs: [
    {
      rank: 1,
      lab: 'Dept A',
      totalJobs: 30,
      runningJobs: 10,
      pendingJobs: 20,
      userCount: 4,
      avgJobsPerUser: 7.5,
      percentOfTotal: 30
    }
  ]
};

const monthlyUserReport = {
  ...weeklyUserReport,
  type: 'monthly',
  period: '2026-02'
};

const weeklyHostReport = {
  type: 'weekly-hosts',
  period: '2026-W06',
  summary: {
    totalJobsProcessed: 100
  },
  topHosts: [
    {
      hostname: 'node001',
      avgRunningJobs: 2,
      peakRunningJobs: 8,
      avgUtilization: 20,
      peakUtilization: 80,
      activityScore: 55,
      mostCommonStatus: 'ok',
      samples: 10
    }
  ],
  allHosts: [
    {
      hostname: 'node001',
      avgRunningJobs: 2,
      peakRunningJobs: 8,
      avgUtilization: 20,
      peakUtilization: 80,
      activityScore: 55,
      mostCommonStatus: 'ok',
      samples: 10
    }
  ]
};

const monthlyHostReport = {
  ...weeklyHostReport,
  type: 'monthly-hosts',
  period: '2026-02'
};

const buildReportsApp = async () => {
  vi.resetModules();

  const generateWeeklyReportMock = vi.fn(async () => weeklyUserReport);
  const generateMonthlyReportMock = vi.fn(async () => monthlyUserReport);
  const getAvailableReportsMock = vi.fn(async () => ({
    weekly: ['2026-W06'],
    monthly: ['2026-02'],
    total: 2
  }));

  const generateWeeklyHostReportMock = vi.fn(async () => weeklyHostReport);
  const generateMonthlyHostReportMock = vi.fn(async () => monthlyHostReport);

  vi.doMock('../../src/server/middleware/auth.middleware.js', () => ({
    requireAuth: (_req, _res, next) => next()
  }));

  vi.doMock('../../src/server/utils/jobUsageReports.js', () => ({
    generateWeeklyReport: generateWeeklyReportMock,
    generateMonthlyReport: generateMonthlyReportMock,
    getAvailableReports: getAvailableReportsMock,
    generateCurrentReports: vi.fn(async () => ({}))
  }));

  vi.doMock('../../src/server/utils/hostUsageReports.js', () => ({
    generateWeeklyHostReport: generateWeeklyHostReportMock,
    generateMonthlyHostReport: generateMonthlyHostReportMock,
    generateCurrentHostReports: vi.fn(async () => ({}))
  }));

  vi.doMock('../../src/server/utils/jobUsageStorage.js', () => ({
    getJobUsageStats: vi.fn(async () => ({
      currentFile: { exists: true },
      directory: { totalSize: 10, fileCount: 2, path: '/tmp' }
    })),
    loadReport: vi.fn(async () => null)
  }));

  vi.doMock('../../src/server/services/command.service.js', () => ({
    getJobUsageMonitoringStatus: vi.fn(() => ({
      active: true,
      interval: '15 minutes',
      nextCapture: 'Unknown'
    }))
  }));

  vi.doMock('../../src/server/utils/labCache.js', () => ({
    updateLabCache: vi.fn(async () => undefined),
    shouldDoDailyLabCacheUpdate: vi.fn(async () => false)
  }));

  vi.doMock('../../src/server/utils/shell.js', () => ({
    executeShellCommand: vi.fn(async () => [
      'USERNAME        TOTAL   RUNNING  PENDING',
      '=========================================',
      'alice           10      2        8'
    ].join('\n'))
  }));

  const { default: reportsRouter } = await import('../../src/server/api/routes/reports.js');

  const app = express();
  app.use(express.json());
  app.use('/api/reports', reportsRouter);

  return {
    app,
    generateWeeklyReportMock,
    generateMonthlyReportMock,
    generateWeeklyHostReportMock,
    generateMonthlyHostReportMock
  };
};

describe('reports routes', () => {
  it('responds on /test', async () => {
    const { app } = await buildReportsApp();
    const response = await request(app).get('/api/reports/test');

    expect(response.status).toBe(200);
    expect(response.body.message).toBe('Reports router is working!');
  });

  it('rejects invalid weekly period format', async () => {
    const { app } = await buildReportsApp();
    const response = await request(app).get('/api/reports/weekly/2026-6');

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('Invalid period format');
  });

  it('rejects invalid monthly period format', async () => {
    const { app } = await buildReportsApp();
    const response = await request(app).get('/api/reports/monthly/2026-M2');

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('Invalid period format');
  });

  it('generates current reports set', async () => {
    const {
      app,
      generateWeeklyReportMock,
      generateMonthlyReportMock,
      generateWeeklyHostReportMock,
      generateMonthlyHostReportMock
    } = await buildReportsApp();

    const response = await request(app)
      .post('/api/reports/generate')
      .send({ type: 'current', force_refresh: true });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.results.user.weekly.period).toBe('2026-W06');
    expect(response.body.results.host.monthly.period).toBe('2026-02');
    expect(generateWeeklyReportMock).toHaveBeenCalled();
    expect(generateMonthlyReportMock).toHaveBeenCalled();
    expect(generateWeeklyHostReportMock).toHaveBeenCalled();
    expect(generateMonthlyHostReportMock).toHaveBeenCalled();
  });

  it('rejects invalid generate report type', async () => {
    const { app } = await buildReportsApp();
    const response = await request(app)
      .post('/api/reports/generate')
      .send({ type: 'bad-type' });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('Invalid report type');
  });

  it('returns host CSV download with expected filename and body', async () => {
    const { app } = await buildReportsApp();
    const response = await request(app)
      .post('/api/reports/download')
      .send({ type: 'weekly-hosts', scope: 'all' });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toContain('weekly-hosts-2026-W06-all-hosts.csv');
    expect(response.text).toContain('ALL HOSTS - WEEKLY-HOSTS 2026-W06');
    expect(response.text).toContain('node001');
  });

  it('rejects invalid export type', async () => {
    const { app } = await buildReportsApp();
    const response = await request(app).get('/api/reports/export/annual/2026-W06/csv');

    expect(response.status).toBe(400);
    expect(response.body.error).toContain('Invalid report type');
  });

  it('exports labs CSV for weekly reports', async () => {
    const { app } = await buildReportsApp();
    const response = await request(app).get('/api/reports/export/weekly/2026-W06/csv?view=labs');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toContain('weekly-2026-W06-labs.csv');
    expect(response.text).toContain('TOP LABS BY USAGE - WEEKLY 2026-W06');
    expect(response.text).toContain('"Dept A"');
  });
});
