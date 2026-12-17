import { checkDatabaseConnection, disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { createApp } from './app.js';

async function startServer() {
  await checkDatabaseConnection();

  const app = createApp();
  const server = app.listen(env.PORT, env.HOST, () => {
    console.log(`BoloKhata backend listening on http://${env.HOST}:${env.PORT}`);
  });

  const shutdown = async (signal) => {
    console.log(`Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch(async (error) => {
  console.error('Failed to start BoloKhata backend:', error);
  await disconnectDatabase();
  process.exit(1);
});
