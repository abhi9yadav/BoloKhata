import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import {
  getCustomerBalanceHandler,
  getCustomerLedgerHandler,
  getCustomers,
  postCustomer,
  postCustomerPayment,
} from './customers.controller.js';
import {
  createCustomerBodySchema,
  createPaymentBodySchema,
  customerIdParamsSchema,
  listCustomersQuerySchema,
} from './customers.schema.js';

const router = Router();

router.get('/', validateRequest({ query: listCustomersQuerySchema }), getCustomers);
router.post('/', validateRequest({ body: createCustomerBodySchema }), postCustomer);
router.get(
  '/:id/balance',
  validateRequest({ params: customerIdParamsSchema }),
  getCustomerBalanceHandler,
);
router.get(
  '/:id/ledger',
  validateRequest({ params: customerIdParamsSchema }),
  getCustomerLedgerHandler,
);
router.post(
  '/:id/payments',
  validateRequest({ params: customerIdParamsSchema, body: createPaymentBodySchema }),
  postCustomerPayment,
);

export default router;
