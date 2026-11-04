import { describe, expect, it } from 'vitest';
import request from 'supertest';
import os from 'os';
import path from 'path';
import fs from 'fs';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lsfwm-app-sec-'));
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdefghijkl';
process.env.SESSION_DB_DIR = tmpRoot;
process.env.LOG_DIR = path.join(tmpRoot, 'logs');
process.env.DATA_DIR = path.join(tmpRoot, 'data');
process.env.TOWER_ENABLED = 'true';
process.env.TOWER_CALLBACK_TOKEN = 'callback-secret-token';
process.env.TOWER_BASE_URL = 'https://tower.example.com';

const { default: app } = await import('../../src/server/app.js');

describe('app security middleware', () => {
  it('rejects a cross-origin state-changing request', async () => {
    const response = await request(app)
      .post('/api/execute')
      .set('Origin', 'https://evil.example')
      .send({ command: 'check_unavailable_hosts' });

    expect(response.status).toBe(403);
  });

  it('lets same-origin requests reach the auth layer', async () => {
    const response = await request(app)
      .post('/api/execute')
      .set('Host', 'localhost:3001')
      .set('Origin', 'http://localhost:3001')
      .send({ command: 'check_unavailable_hosts' });

    expect(response.status).toBe(401);
  });

  it('rejects Tower callbacks with a missing or wrong token', async () => {
    const missing = await request(app).post('/api/health/tower/callback').send({});
    const wrong = await request(app)
      .post('/api/health/tower/callback')
      .set('x-callback-token', 'wrong-token')
      .send({});

    expect(missing.status).toBe(401);
    expect(wrong.status).toBe(401);
  });

  it('rejects anonymous access to reports and logs', async () => {
    const reports = await request(app).get('/api/reports/weekly');
    const logs = await request(app).get('/api/logs/errors');

    expect(reports.status).toBe(401);
    expect(logs.status).toBe(401);
  });

  it('accepts a Tower callback carrying the configured token', async () => {
    const response = await request(app)
      .post('/api/health/tower/callback')
      .set('x-callback-token', 'callback-secret-token')
      .send({ status: 'successful' });

    expect(response.status).toBe(200);
  });
});
