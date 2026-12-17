import { getHealthStatus } from './health.service.js';

export async function getHealth(_req, res) {
  const health = await getHealthStatus();
  const statusCode = health.status === 'ok' ? 200 : 503;

  return res.status(statusCode).json({
    success: health.status === 'ok',
    data: health,
  });
}
