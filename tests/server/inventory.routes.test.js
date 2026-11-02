import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const buildInventoryApp = async (mockPayload) => {
  vi.resetModules();

  vi.doMock('../../src/server/middleware/auth.middleware.js', () => ({
    requireAuth: (req, _res, next) => {
      req.session = { user: { username: 'session-user', isLocalAdmin: true } };
      next();
    }
  }));

  vi.doMock('../../src/server/config/server.config.js', () => ({
    default: {
      inventory: {
        enabled: true,
        baseUrl: 'https://inventory.example.test',
        integrationToken: 'secret-token',
        timeoutMs: 5000,
        cacheTtlMs: 60000
      }
    }
  }));

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => mockPayload
    }))
  );

  const { default: inventoryRouter } = await import('../../src/server/api/routes/inventory.js');

  const app = express();
  app.use('/api', inventoryRouter);
  return app;
};

describe('inventory routes', () => {
  it('returns mapped inventory context for an authenticated host lookup', async () => {
    const app = await buildInventoryApp({
      rows: [
        {
          query_hostname: 'node001',
          hostname: 'node001.example.test',
          short_hostname: 'node001',
          host_class: 'Physical',
          status: 'OK',
          status_source: 'ping',
          last_seen: '2026-04-09T08:00:00Z',
          archived: 0,
          archive_reason: null,
          archive_notes: null,
          archived_at: null,
          removal_date: null,
          removed_by: null,
          archive_source: null,
          manufacturer: 'Dell',
          model_name: 'PowerEdge C6520',
          serial_number: 'SN0000000',
          rack: 'R01',
          rack_place: 'U-41',
          dcim_chassis: 'CHASSIS 001',
          room_name: 'Data Center A',
          cage_name: 'Rack A',
          install_date: '2024-01-01',
          updated_at: '2026-04-09T08:05:00Z'
        }
      ],
      missing: []
    });

    const response = await request(app).get('/api/inventory-context/node001');

    expect(response.status).toBe(200);
    expect(response.body.enabled).toBe(true);
    expect(response.body.available).toBe(true);
    expect(response.body.found).toBe(true);
    expect(response.body.context.shortHostname).toBe('node001');
    expect(response.body.context.rack).toBe('R01');
    expect(response.body.context.modelName).toBe('PowerEdge C6520');
    expect(response.body.linkUrl).toContain('hostname=node001');
  });

  it('returns a non-blocking unavailable payload when Inventory is unreachable', async () => {
    vi.resetModules();

    vi.doMock('../../src/server/middleware/auth.middleware.js', () => ({
      requireAuth: (req, _res, next) => {
        req.session = { user: { username: 'session-user', isLocalAdmin: true } };
        next();
      }
    }));

    vi.doMock('../../src/server/config/server.config.js', () => ({
      default: {
        inventory: {
          enabled: true,
          baseUrl: 'https://inventory.example.test',
          integrationToken: 'secret-token',
          timeoutMs: 5000,
          cacheTtlMs: 60000
        }
      }
    }));

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('connect ECONNREFUSED');
      })
    );

    const { default: inventoryRouter } = await import('../../src/server/api/routes/inventory.js');

    const app = express();
    app.use('/api', inventoryRouter);

    const response = await request(app).get('/api/inventory-context/node001');

    expect(response.status).toBe(200);
    expect(response.body.enabled).toBe(true);
    expect(response.body.available).toBe(false);
    expect(response.body.found).toBe(false);
    expect(response.body.error).toContain('ECONNREFUSED');
  });
});
