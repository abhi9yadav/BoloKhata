import {
  adjustProductStock,
  bulkRestockProducts,
  listLowStockProducts,
  listPriceHistory,
  listStockMovements,
} from './inventory.service.js';

export async function getMovements(req, res) {
  const filters = req.validated?.query ?? {};
  const movements = await listStockMovements(filters);
  return res.status(200).json({
    success: true,
    data: movements,
    meta: {
      total: movements.length,
    },
  });
}

export async function getLowStock(_req, res) {
  const items = await listLowStockProducts();
  return res.status(200).json({
    success: true,
    data: items,
    meta: {
      total: items.length,
    },
  });
}

export async function getPriceHistory(req, res) {
  const filters = req.validated?.query ?? {};
  const history = await listPriceHistory(filters);
  return res.status(200).json({
    success: true,
    data: history,
    meta: {
      total: history.length,
    },
  });
}

export async function postBulkRestock(req, res) {
  const body = req.validated.body;
  const headerKey = req.get('Idempotency-Key')?.trim();
  const idempotencyKey = body.idempotencyKey || headerKey;

  const result = await bulkRestockProducts({
    items: body.items,
    idempotencyKey,
  });

  return res.status(result.idempotentReplay ? 200 : 201).json({
    success: true,
    data: result,
    meta: {
      idempotentReplay: result.idempotentReplay,
    },
  });
}

export async function postAdjustStock(req, res) {
  const body = req.validated.body;
  const headerKey = req.get('Idempotency-Key')?.trim();
  const idempotencyKey = body.idempotencyKey || headerKey;

  const result = await adjustProductStock({
    ...body,
    idempotencyKey,
  });

  return res.status(result.idempotentReplay ? 200 : 201).json({
    success: true,
    data: result,
    meta: {
      idempotentReplay: result.idempotentReplay,
    },
  });
}
