import express from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { getInfrastructureSummary } from '../../utils/infrastructureMetricsClient.js';

const router = express.Router();

router.get('/infrastructure/summary', requireAuth, async (_req, res) => {
  try {
    const payload = await getInfrastructureSummary();
    res.json(payload);
  } catch (error) {
    console.error('Infrastructure summary lookup failed:', error);
    res.status(500).json({
      enabled: true,
      available: false,
      partial: false,
      asOf: null,
      summary: null,
      errors: ['Infrastructure summary lookup failed.'],
      source: {
        provider: 'grafana',
        orgId: null
      }
    });
  }
});

export default router;
