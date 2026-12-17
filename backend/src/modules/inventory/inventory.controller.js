import { listLowStockProducts, listStockMovements } from './inventory.service.js';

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
