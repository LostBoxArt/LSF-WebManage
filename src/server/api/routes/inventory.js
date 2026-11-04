import express from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { getInventoryContext } from '../../utils/inventoryClient.js';
import config from '../../config/server.config.js';

const router = express.Router();

router.get('/inventory-context/:hostname', requireAuth, async (req, res) => {
  try {
    const payload = await getInventoryContext(req.params.hostname);
    res.json(payload);
  } catch (error) {
    console.error('Inventory context lookup failed:', error);
    res.status(500).json({
      enabled: Boolean(config.inventory?.enabled),
      available: false,
      found: false,
      context: null,
      error: 'Inventory context lookup failed.',
      linkUrl: null
    });
  }
});

export default router;
