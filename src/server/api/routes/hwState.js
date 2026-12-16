import express from 'express';

import config from '../../config/server.config.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { getHwState, getHwStateForHost, clearHwStateCache } from '../../utils/hwStateStore.js';
import { refreshHwStateReport } from '../../utils/hwStateRefresh.js';
import { logError } from '../../utils/logger.js';

const router = express.Router();

const hardwareConfig = () => config.hardware || {};

const disabledPayload = () => ({
  enabled: false,
  available: false,
  generatedAt: null,
  hostSource: null,
  vendors: {},
  summary: {
    total: 0, ok: 0, warning: 0, critical: 0, offline: 0, unknown: 0, unmanaged: 0, attention: 0
  },
  hosts: [],
  error: null
});

router.get('/hw-state', requireAuth, async (req, res) => {
  const hardware = hardwareConfig();

  if (!hardware.enabled) {
    return res.json(disabledPayload());
  }

  try {
    const payload = await getHwState({
      reportDir: hardware.reportDir,
      cacheTtlMs: hardware.cacheTtlMs
    });
    return res.json(payload);
  } catch (error) {
    logError('[HW STATE] Lookup failed:', error);
    return res.status(500).json({
      ...disabledPayload(),
      enabled: true,
      error: 'Hardware state lookup failed.'
    });
  }
});

router.get('/hw-state/:hostname', requireAuth, async (req, res) => {
  const hardware = hardwareConfig();

  if (!hardware.enabled) {
    return res.json({ enabled: false, available: false, found: false, host: null, error: null });
  }

  try {
    const payload = await getHwStateForHost(req.params.hostname, {
      reportDir: hardware.reportDir,
      cacheTtlMs: hardware.cacheTtlMs
    });
    return res.json({ enabled: true, ...payload });
  } catch (error) {
    logError('[HW STATE] Host lookup failed:', error);
    return res.status(500).json({
      enabled: true,
      available: false,
      found: false,
      host: null,
      error: 'Hardware state lookup failed.'
    });
  }
});

router.post('/hw-state/refresh', requireAuth, async (req, res) => {
  const hardware = hardwareConfig();

  if (!hardware.enabled) {
    return res.status(503).json({ success: false, error: 'Hardware state collection is disabled.' });
  }

  if (hardware.canRefresh === false) {
    return res.status(503).json({ success: false, error: 'Hardware state is read-only. Configure a vendor or a custom generator.' });
  }

  try {
    await refreshHwStateReport({
      scriptPath: hardware.generatorScript,
      reportDir: hardware.reportDir,
      timeoutMs: hardware.generatorTimeoutMs
    });

    clearHwStateCache(hardware.reportDir);

    const payload = await getHwState({
      reportDir: hardware.reportDir,
      cacheTtlMs: hardware.cacheTtlMs,
      force: true
    });

    return res.json({ success: true, ...payload });
  } catch (error) {
    logError('[HW STATE] Refresh failed:', error);
    return res.status(500).json({ success: false, error: 'Hardware state refresh failed.' });
  }
});

export default router;
