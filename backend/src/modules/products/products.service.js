import { prisma } from '../../config/database.js';
import { AppError } from '../../middleware/errorHandler.js';
import { serializeAliases, toProductDto } from './products.mapper.js';

export const MOVEMENT_TYPES = Object.freeze({
  INITIAL_STOCK: 'INITIAL_STOCK',
  RESTOCK: 'RESTOCK',
  SALE: 'SALE',
  ADJUSTMENT: 'ADJUSTMENT',
  ORDER_EDIT: 'ORDER_EDIT',
  ORDER_CANCEL: 'ORDER_CANCEL',
});

async function assertNoDuplicateActiveName(tx, name, excludeId = null) {
  const normalizedTarget = name.trim().toLocaleLowerCase();
  const activeProducts = await tx.product.findMany({
    where: {
      isActive: true,
      ...(excludeId !== null ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, name: true },
  });

  const conflict = activeProducts.find(
    (item) => item.name.trim().toLocaleLowerCase() === normalizedTarget,
  );

  if (conflict) {
    throw new AppError(
      `An active product named "${conflict.name}" already exists`,
      409,
      'DUPLICATE_PRODUCT',
    );
  }
}

export async function listProducts(filters = {}) {
  const { search, category, trackInventory, includeInactive = false, lowStockOnly = false } = filters;

  const where = {
    ...(includeInactive ? {} : { isActive: true }),
    ...(trackInventory !== undefined ? { trackInventory } : {}),
  };

  const rows = await prisma.product.findMany({
    where,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

  let products = rows.map(toProductDto);

  const categories = [...new Set(products.map((item) => item.category))].sort((a, b) =>
    a.localeCompare(b),
  );

  if (category) {
    const targetCategory = category.toLocaleLowerCase();
    products = products.filter((item) => item.category.toLocaleLowerCase() === targetCategory);
  }

  if (search) {
    const query = search.toLocaleLowerCase();
    products = products.filter((item) => {
      if (item.name.toLocaleLowerCase().includes(query)) return true;
      if (item.category.toLocaleLowerCase().includes(query)) return true;
      return item.aliases.some((alias) => alias.toLocaleLowerCase().includes(query));
    });
  }

  if (lowStockOnly) {
    products = products.filter((item) => item.isLowStock);
  }

  return {
    products,
    meta: {
      total: products.length,
      categories,
    },
  };
}

export async function getProductById(id) {
  const product = await prisma.product.findUnique({
    where: { id },
  });

  if (!product) {
    throw new AppError(`Product with id ${id} not found`, 404, 'PRODUCT_NOT_FOUND');
  }

  return toProductDto(product);
}

export async function createProduct(input) {
  const created = await prisma.$transaction(async (tx) => {
    await assertNoDuplicateActiveName(tx, input.name);

    const stockQuantity = input.trackInventory ? input.stockQuantity : 0;

    const product = await tx.product.create({
      data: {
        name: input.name,
        category: input.category,
        aliases: serializeAliases(input.aliases),
        priceInPaise: input.priceInPaise,
        stockQuantity,
        lowStockThreshold: input.lowStockThreshold,
        trackInventory: input.trackInventory,
        isActive: true,
      },
    });

    if (product.trackInventory && stockQuantity > 0) {
      await tx.stockMovement.create({
        data: {
          productId: product.id,
          quantityChange: stockQuantity,
          movementType: MOVEMENT_TYPES.INITIAL_STOCK,
          reason: input.initialStockReason || 'Opening stock on product creation',
        },
      });
    }

    return product;
  });

  return toProductDto(created);
}

export async function updateProduct(id, input) {
  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.product.findUnique({ where: { id } });

    if (!existing || !existing.isActive) {
      throw new AppError(`Active product with id ${id} not found`, 404, 'PRODUCT_NOT_FOUND');
    }

    if (input.name !== undefined) {
      await assertNoDuplicateActiveName(tx, input.name, id);
    }

    const nextTrackInventory =
      input.trackInventory !== undefined ? input.trackInventory : existing.trackInventory;

    if (!nextTrackInventory && input.stockQuantity !== undefined && input.stockQuantity !== existing.stockQuantity) {
      if (input.stockQuantity > 0) {
        throw new AppError(
          'Freshly prepared products do not track finished-product stock',
          400,
          'INVENTORY_NOT_TRACKED',
        );
      }
    }

    const nextStockQuantity = nextTrackInventory
      ? input.stockQuantity !== undefined
        ? input.stockQuantity
        : existing.stockQuantity
      : 0;

    if (nextStockQuantity < 0) {
      throw new AppError('Stock quantity cannot be negative', 400, 'NEGATIVE_STOCK');
    }

    const stockDelta = nextStockQuantity - existing.stockQuantity;

    const product = await tx.product.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.aliases !== undefined ? { aliases: serializeAliases(input.aliases) } : {}),
        ...(input.priceInPaise !== undefined ? { priceInPaise: input.priceInPaise } : {}),
        ...(input.lowStockThreshold !== undefined
          ? { lowStockThreshold: input.lowStockThreshold }
          : {}),
        ...(input.trackInventory !== undefined ? { trackInventory: input.trackInventory } : {}),
        stockQuantity: nextStockQuantity,
      },
    });

    if (stockDelta !== 0 && (nextTrackInventory || existing.trackInventory)) {
      await tx.stockMovement.create({
        data: {
          productId: product.id,
          quantityChange: stockDelta,
          movementType: MOVEMENT_TYPES.ADJUSTMENT,
          reason:
            input.adjustmentReason ||
            (nextTrackInventory
              ? 'Manual stock adjustment via product edit'
              : 'Converted product to freshly prepared (non-tracked)'),
        },
      });
    }

    return product;
  });

  return toProductDto(updated);
}

export async function softDeleteProduct(id) {
  const existing = await prisma.product.findUnique({ where: { id } });

  if (!existing || !existing.isActive) {
    throw new AppError(`Active product with id ${id} not found`, 404, 'PRODUCT_NOT_FOUND');
  }

  const deleted = await prisma.product.update({
    where: { id },
    data: { isActive: false },
  });

  return toProductDto(deleted);
}

export async function restockProduct(id, { quantity, reason }) {
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.product.findUnique({ where: { id } });

    if (!existing || !existing.isActive) {
      throw new AppError(`Active product with id ${id} not found`, 404, 'PRODUCT_NOT_FOUND');
    }

    if (!existing.trackInventory) {
      throw new AppError(
        'Cannot restock a freshly prepared product that does not track finished stock',
        400,
        'INVENTORY_NOT_TRACKED',
      );
    }

    const updatedProduct = await tx.product.update({
      where: { id },
      data: {
        stockQuantity: {
          increment: quantity,
        },
      },
    });

    const movement = await tx.stockMovement.create({
      data: {
        productId: id,
        quantityChange: quantity,
        movementType: MOVEMENT_TYPES.RESTOCK,
        reason: reason || 'Manual restock',
      },
    });

    return {
      product: toProductDto(updatedProduct),
      movement,
    };
  });

  return result;
}
