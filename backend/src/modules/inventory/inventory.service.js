import { prisma } from '../../config/database.js';
import { toProductDto } from '../products/products.mapper.js';

export async function listStockMovements(filters = {}) {
  const { productId, movementType, limit = 50 } = filters;

  const movements = await prisma.stockMovement.findMany({
    where: {
      ...(productId !== undefined ? { productId } : {}),
      ...(movementType !== undefined ? { movementType } : {}),
    },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          category: true,
          trackInventory: true,
          isActive: true,
        },
      },
    },
    orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
    take: limit,
  });

  return movements;
}

export async function listLowStockProducts() {
  const trackedActiveProducts = await prisma.product.findMany({
    where: {
      isActive: true,
      trackInventory: true,
    },
    orderBy: [{ stockQuantity: 'asc' }, { name: 'asc' }],
  });

  return trackedActiveProducts
    .filter((product) => product.stockQuantity <= product.lowStockThreshold)
    .map(toProductDto);
}
