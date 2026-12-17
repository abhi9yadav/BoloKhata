import { checkDatabaseConnection } from '../../config/database.js';
import { env } from '../../config/env.js';

export async function getHealthStatus() {
  let database = {
    provider: 'sqlite',
    status: 'disconnected',
  };

  try {
    database = await checkDatabaseConnection();
  } catch (error) {
    database = {
      provider: 'sqlite',
      status: 'disconnected',
      message: error?.message || 'Database check failed',
    };
  }

  const healthy = database.status === 'connected';

  return {
    status: healthy ? 'ok' : 'degraded',
    service: 'bolokhata-api',
    environment: env.NODE_ENV,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    database,
    ai: {
      llmModel: env.GROQ_LLM_MODEL,
      sttModel: env.GROQ_STT_MODEL,
      groqConfigured: Boolean(env.GROQ_API_KEY.trim()),
    },
  };
}
