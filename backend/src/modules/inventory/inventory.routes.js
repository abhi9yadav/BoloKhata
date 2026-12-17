import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import { getLowStock, getMovements } from './inventory.controller.js';
import { listMovementsQuerySchema } from './inventory.schema.js';

const router = Router();

router.get('/movements', validateRequest({ query: listMovementsQuerySchema }), getMovements);
router.get('/low-stock', getLowStock);

export default router;
