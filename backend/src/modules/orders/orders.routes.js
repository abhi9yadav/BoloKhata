import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import {
  getOrder,
  getOrders,
  patchOrder,
  postCancelOrder,
  postOrder,
  postOrderPreview,
} from './orders.controller.js';
import {
  createOrderBodySchema,
  listOrdersQuerySchema,
  orderIdParamsSchema,
  previewOrderBodySchema,
  updateOrderBodySchema,
} from './orders.schema.js';

const router = Router();

router.post('/preview', validateRequest({ body: previewOrderBodySchema }), postOrderPreview);
router.post('/', validateRequest({ body: createOrderBodySchema }), postOrder);
router.get('/', validateRequest({ query: listOrdersQuerySchema }), getOrders);
router.get('/:id', validateRequest({ params: orderIdParamsSchema }), getOrder);
router.patch(
  '/:id',
  validateRequest({ params: orderIdParamsSchema, body: updateOrderBodySchema }),
  patchOrder,
);
router.post('/:id/cancel', validateRequest({ params: orderIdParamsSchema }), postCancelOrder);

export default router;
