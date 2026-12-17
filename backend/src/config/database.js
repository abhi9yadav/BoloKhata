import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.__bolokhataPrisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  globalForPrisma.__bolokhataPrisma = prisma;
}

/**
 * Verifies SQLite connectivity via a lightweight raw query.
 */
export async function checkDatabaseConnection() {
  await prisma.$queryRaw`SELECT 1`;
  return {
    provider: 'sqlite',
    status: 'connected',
  };
}

export async function disconnectDatabase() {
  await prisma.$disconnect();
}
