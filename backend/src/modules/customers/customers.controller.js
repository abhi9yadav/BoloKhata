import {
  createCustomer,
  getCustomerBalance,
  getCustomerLedger,
  listCustomers,
  listOutstandingCustomers,
  recordCustomerPayment,
} from './customers.service.js';

export async function getCustomers(req, res) {
  const filters = req.validated?.query ?? {};
  const customers = await listCustomers(filters);
  return res.status(200).json({
    success: true,
    data: customers,
    meta: { total: customers.length },
  });
}

export async function postCustomer(req, res) {
  const customer = await createCustomer(req.validated.body);
  return res.status(201).json({
    success: true,
    data: customer,
  });
}

export async function getCustomerBalanceHandler(req, res) {
  const { id } = req.validated.params;
  const balance = await getCustomerBalance(id);
  return res.status(200).json({
    success: true,
    data: balance,
  });
}

export async function getCustomerLedgerHandler(req, res) {
  const { id } = req.validated.params;
  const ledger = await getCustomerLedger(id);
  return res.status(200).json({
    success: true,
    data: ledger,
  });
}

export async function postCustomerPayment(req, res) {
  const { id } = req.validated.params;
  const body = req.validated.body;
  const headerKey = req.get('Idempotency-Key')?.trim();
  const idempotencyKey = body.idempotencyKey || headerKey;

  const { payment, balance, idempotentReplay } = await recordCustomerPayment(id, {
    ...body,
    idempotencyKey,
  });

  return res.status(idempotentReplay ? 200 : 201).json({
    success: true,
    data: {
      payment,
      balance,
    },
    meta: {
      idempotentReplay,
    },
  });
}

export async function getOutstandingKhata(_req, res) {
  const result = await listOutstandingCustomers();
  return res.status(200).json({
    success: true,
    data: result,
  });
}
