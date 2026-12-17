import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import {
  deleteProduct,
  getProduct,
  getProducts,
  patchProduct,
  postProduct,
  postRestockProduct,
} from './products.controller.js';
import {
  createProductBodySchema,
  listProductsQuerySchema,
  productIdParamsSchema,
  restockProductBodySchema,
  updateProductBodySchema,
} from './products.schema.js';

const router = Router();

router.get('/', validateRequest({ query: listProductsQuerySchema }), getProducts);
router.post('/', validateRequest({ body: createProductBodySchema }), postProduct);
router.get('/:id', validateRequest({ params: productIdParamsSchema }), getProduct);
router.patch(
  '/:id',
  validateRequest({ params: productIdParamsSchema, body: updateProductBodySchema }),
  patchProduct,
);
router.delete('/:id', validateRequest({ params: productIdParamsSchema }), deleteProduct);
router.post(
  '/:id/restock',
  validateRequest({ params: productIdParamsSchema, body: restockProductBodySchema }),
  postRestockProduct,
);

export default router;
