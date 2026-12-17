import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import {
  getLowStock,
  getMovements,
  getPriceHistory,
  postAdjustStock,
  postBulkRestock,
} from './inventory.controller.js';
import {
  adjustStockBodySchema,
  bulkRestockBodySchema,
  listMovementsQuerySchema,
  listPriceHistoryQuerySchema,
} from './inventory.schema.js';

const router = Router();

router.get('/movements', validateRequest({ query: listMovementsQuerySchema }), getMovements);
router.get('/low-stock', getLowStock);
router.get('/price-history', validateRequest({ query: listPriceHistoryQuerySchema }), getPriceHistory);
router.post('/bulk-restock', validateRequest({ body: bulkRestockBodySchema }), postBulkRestock);
router.post('/adjust', validateRequest({ body: adjustStockBodySchema }), postAdjustStock);

export default router;
