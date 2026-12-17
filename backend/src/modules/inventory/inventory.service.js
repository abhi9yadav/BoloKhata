import { prisma } from '../../config/database.js';
import { AppError } from '../../middleware/errorHandler.js';
import { toProductDto } from '../products/products.mapper.js';
import { MOVEMENT_TYPES } from '../products/products.service.js';

export async function listStockMovements(filters = {}) {
  const { productId, movementType, limit = 50 } = filters;

  return prisma.stockMovement.findMany({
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

export async function listPriceHistory(filters = {}) {
  const { productId, limit = 50 } = filters;

  return prisma.priceHistory.findMany({
    where: {
      ...(productId !== undefined ? { productId } : {}),
    },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          category: true,
        },
      },
    },
    orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
    take: limit,
  });
}

export async function bulkRestockProducts({ items, idempotencyKey }) {
  if (!idempotencyKey || !idempotencyKey.trim()) {
    throw new AppError('idempotencyKey is required', 400, 'VALIDATION_ERROR');
  }
  const cleanKey = idempotencyKey.trim();

  const existingOp = await prisma.inventoryOperation.findUnique({
    where: { idempotencyKey: cleanKey },
    include: {
      movements: {
        include: { product: true },
        orderBy: { id: 'asc' },
      },
    },
  });
  if (existingOp) {
    return {
      operation: existingOp,
      items: existingOp.movements.map((m) => ({
        product: toProductDto(m.product),
        movement: m,
      })),
      idempotentReplay: true,
    };
  }

  // Combine duplicate product IDs in the same bulk request
  const combined = new Map();
  for (const item of items) {
    const prev = combined.get(item.productId);
    combined.set(item.productId, {
      productId: item.productId,
      quantity: (prev?.quantity ?? 0) + item.quantity,
      reason: item.reason || prev?.reason,
    });
  }
  const normalizedItems = Array.from(combined.values());

  try {
    return await prisma.$transaction(async (tx) => {
      const existingInTx = await tx.inventoryOperation.findUnique({
        where: { idempotencyKey: cleanKey },
        include: {
          movements: {
            include: { product: true },
            orderBy: { id: 'asc' },
          },
        },
      });
      if (existingInTx) {
        return {
          operation: existingInTx,
          items: existingInTx.movements.map((m) => ({
            product: toProductDto(m.product),
            movement: m,
          })),
          idempotentReplay: true,
        };
      }

      const productIds = normalizedItems.map((i) => i.productId);
      const products = await tx.product.findMany({
        where: { id: { in: productIds } },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      for (const entry of normalizedItems) {
        const product = productMap.get(entry.productId);
        if (!product || !product.isActive) {
          throw new AppError(
            `Active product with id ${entry.productId} not found`,
            404,
            'PRODUCT_NOT_FOUND',
          );
        }
        if (!product.trackInventory) {
          throw new AppError(
            `Cannot restock "${product.name}" because it is freshly prepared (no finished stock tracking)`,
            400,
            'INVENTORY_NOT_TRACKED',
          );
        }
      }

      const operation = await tx.inventoryOperation.create({
        data: {
          operationType: 'RESTOCK_MULTIPLE_PRODUCTS',
          idempotencyKey: cleanKey,
          summary: `Bulk restock of ${normalizedItems.length} product(s)`,
        },
      });

      const results = [];
      for (const entry of normalizedItems) {
        const prevProduct = productMap.get(entry.productId);
        const updatedProduct = await tx.product.update({
          where: { id: entry.productId },
          data: {
            stockQuantity: { increment: entry.quantity },
          },
        });

        const movement = await tx.stockMovement.create({
          data: {
            productId: entry.productId,
            operationId: operation.id,
            quantityChange: entry.quantity,
            previousStock: prevProduct.stockQuantity,
            newStock: updatedProduct.stockQuantity,
            movementType: MOVEMENT_TYPES.RESTOCK,
            reason: entry.reason || 'Voice bulk restock',
          },
        });

        results.push({
          product: toProductDto(updatedProduct),
          movement,
        });
      }

      return {
        operation,
        items: results,
        idempotentReplay: false,
      };
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      const winner = await prisma.inventoryOperation.findUnique({
        where: { idempotencyKey: cleanKey },
        include: {
          movements: {
            include: { product: true },
            orderBy: { id: 'asc' },
          },
        },
      });
      if (winner) {
        return {
          operation: winner,
          items: winner.movements.map((m) => ({
            product: toProductDto(m.product),
            movement: m,
          })),
          idempotentReplay: true,
        };
      }
    }
    throw error;
  }
}

export async function adjustProductStock({
  productId,
  mode,
  quantity,
  reason,
  idempotencyKey,
}) {
  if (!idempotencyKey || !idempotencyKey.trim()) {
    throw new AppError('idempotencyKey is required', 400, 'VALIDATION_ERROR');
  }
  const cleanKey = idempotencyKey.trim();

  const existingOp = await prisma.inventoryOperation.findUnique({
    where: { idempotencyKey: cleanKey },
    include: {
      movements: { include: { product: true } },
    },
  });
  if (existingOp?.movements?.[0]) {
    return {
      product: toProductDto(existingOp.movements[0].product),
      movement: existingOp.movements[0],
      idempotentReplay: true,
    };
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const existingInTx = await tx.inventoryOperation.findUnique({
        where: { idempotencyKey: cleanKey },
        include: { movements: { include: { product: true } } },
      });
      if (existingInTx?.movements?.[0]) {
        return {
          product: toProductDto(existingInTx.movements[0].product),
          movement: existingInTx.movements[0],
          idempotentReplay: true,
        };
      }

      const existing = await tx.product.findUnique({ where: { id: productId } });
      if (!existing || !existing.isActive) {
        throw new AppError(`Active product with id ${productId} not found`, 404, 'PRODUCT_NOT_FOUND');
      }

      if (!existing.trackInventory) {
        throw new AppError(
          `Cannot adjust stock for "${existing.name}" because it is freshly prepared (no finished stock tracking)`,
          400,
          'INVENTORY_NOT_TRACKED',
        );
      }

      let updatedProduct;
      let quantityChange;
      let movementType;
      let defaultReason;

      if (mode === 'REMOVE_DAMAGED') {
        const decremented = await tx.product.updateMany({
          where: {
            id: productId,
            isActive: true,
            stockQuantity: { gte: quantity },
          },
          data: {
            stockQuantity: { decrement: quantity },
          },
        });
        if (decremented.count === 0) {
          throw new AppError(
            `Cannot deduct ${quantity} damaged units from "${existing.name}": only ${existing.stockQuantity} in stock`,
            400,
            'INSUFFICIENT_STOCK',
            {
              productId,
              productName: existing.name,
              requestedQuantity: quantity,
              availableStock: existing.stockQuantity,
            },
          );
        }
        updatedProduct = await tx.product.findUnique({ where: { id: productId } });
        quantityChange = -quantity;
        movementType = MOVEMENT_TYPES.DAMAGED;
        defaultReason = 'Damaged / spoiled stock removed';
      } else {
        updatedProduct = await tx.product.update({
          where: { id: productId },
          data: { stockQuantity: quantity },
        });
        quantityChange = quantity - existing.stockQuantity;
        movementType = MOVEMENT_TYPES.ADJUSTMENT;
        defaultReason = `Stock adjusted from ${existing.stockQuantity} to ${quantity}`;
      }

      const operation = await tx.inventoryOperation.create({
        data: {
          operationType: mode,
          idempotencyKey: cleanKey,
          summary: `${existing.name}: ${existing.stockQuantity} -> ${updatedProduct.stockQuantity}`,
        },
      });

      const movement = await tx.stockMovement.create({
        data: {
          productId,
          operationId: operation.id,
          quantityChange,
          previousStock: existing.stockQuantity,
          newStock: updatedProduct.stockQuantity,
          movementType,
          reason: reason || defaultReason,
        },
      });

      return {
        product: toProductDto(updatedProduct),
        movement,
        idempotentReplay: false,
      };
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      const winner = await prisma.inventoryOperation.findUnique({
        where: { idempotencyKey: cleanKey },
        include: { movements: { include: { product: true } } },
      });
      if (winner?.movements?.[0]) {
        return {
          product: toProductDto(winner.movements[0].product),
          movement: winner.movements[0],
          idempotentReplay: true,
        };
      }
    }
    throw error;
  }
}
