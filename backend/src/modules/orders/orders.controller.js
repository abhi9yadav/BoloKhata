import {
  cancelOrder,
  createOrder,
  getOrderById,
  listOrders,
  previewOrder,
  updateOrder,
} from './orders.service.js';

export async function postOrderPreview(req, res) {
  const preview = await previewOrder(req.validated.body);
  return res.status(200).json({
    success: true,
    data: preview,
  });
}

export async function postOrder(req, res) {
  const body = req.validated.body;
  const headerKey = req.get('Idempotency-Key')?.trim();
  const idempotencyKey = body.idempotencyKey || headerKey;

  const { order, idempotentReplay } = await createOrder({
    ...body,
    idempotencyKey,
  });

  return res.status(idempotentReplay ? 200 : 201).json({
    success: true,
    data: order,
    meta: {
      idempotentReplay,
    },
  });
}

export async function getOrders(req, res) {
  const filters = req.validated?.query ?? {};
  const orders = await listOrders(filters);
  return res.status(200).json({
    success: true,
    data: orders,
    meta: {
      total: orders.length,
    },
  });
}

export async function getOrder(req, res) {
  const { id } = req.validated.params;
  const order = await getOrderById(id);
  return res.status(200).json({
    success: true,
    data: order,
  });
}

export async function patchOrder(req, res) {
  const { id } = req.validated.params;
  const order = await updateOrder(id, req.validated.body);
  return res.status(200).json({
    success: true,
    data: order,
  });
}

export async function postCancelOrder(req, res) {
  const { id } = req.validated.params;
  const order = await cancelOrder(id);
  return res.status(200).json({
    success: true,
    data: order,
  });
}
