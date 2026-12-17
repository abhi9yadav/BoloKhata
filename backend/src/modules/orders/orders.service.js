import { prisma } from '../../config/database.js';
import { AppError } from '../../middleware/errorHandler.js';
import { MOVEMENT_TYPES } from '../products/products.service.js';

const ORDER_INCLUDE = {
  customer: {
    select: {
      id: true,
      name: true,
      phone: true,
      identifier: true,
    },
  },
  items: {
    orderBy: { id: 'asc' },
  },
  paymentAllocations: {
    orderBy: { id: 'asc' },
  },
};

function combineOrderItems(rawItems) {
  const combined = new Map();
  for (const item of rawItems) {
    combined.set(item.productId, (combined.get(item.productId) ?? 0) + item.quantity);
  }
  return Array.from(combined.entries()).map(([productId, quantity]) => ({
    productId,
    quantity,
  }));
}

async function resolveCustomerInTx(tx, { customerId, customerName }) {
  const trimmedName = customerName?.trim() || '';

  if (customerId !== undefined && customerId !== null) {
    const existingCustomer = await tx.customer.findUnique({ where: { id: customerId } });
    if (!existingCustomer) {
      throw new AppError(`Customer with id ${customerId} not found`, 404, 'CUSTOMER_NOT_FOUND');
    }
    return {
      customerId: existingCustomer.id,
      customerDisplayName: trimmedName || existingCustomer.name,
    };
  }

  if (!trimmedName || trimmedName.toLocaleLowerCase() === 'walk-in customer') {
    return {
      customerId: null,
      customerDisplayName: 'Walk-in Customer',
    };
  }

  const normalizedName = trimmedName.toLocaleLowerCase();
  const matches = await tx.customer.findMany({
    where: { normalizedName },
    orderBy: { id: 'asc' },
  });

  if (matches.length > 1) {
    throw new AppError(
      `Multiple customers named "${trimmedName}" exist. Please select the specific customer.`,
      409,
      'AMBIGUOUS_CUSTOMER',
      {
        candidates: matches.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          identifier: c.identifier,
        })),
      },
    );
  }

  const customer =
    matches.length === 1
      ? matches[0]
      : await tx.customer.create({
          data: {
            name: trimmedName,
            normalizedName,
          },
        });

  return {
    customerId: customer.id,
    customerDisplayName: trimmedName,
  };
}

function assertProductAvailable(product, productId) {
  if (!product) {
    throw new AppError(`Product with id ${productId} not found`, 404, 'PRODUCT_NOT_FOUND');
  }
  if (!product.isActive) {
    throw new AppError(`Product "${product.name}" is inactive`, 400, 'PRODUCT_INACTIVE');
  }
}

export async function previewOrder({ items }) {
  const combinedItems = combineOrderItems(items);
  const productIds = combinedItems.map((item) => item.productId);

  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
  });
  const productMap = new Map(products.map((product) => [product.id, product]));

  const previewItems = [];
  let totalAmountInPaise = 0;

  for (const entry of combinedItems) {
    const product = productMap.get(entry.productId);
    assertProductAvailable(product, entry.productId);

    if (product.trackInventory && product.stockQuantity < entry.quantity) {
      throw new AppError(
        `Insufficient stock for "${product.name}": requested ${entry.quantity}, available ${product.stockQuantity}`,
        400,
        'INSUFFICIENT_STOCK',
        {
          productId: product.id,
          productName: product.name,
          requestedQuantity: entry.quantity,
          availableStock: product.stockQuantity,
        },
      );
    }

    const subtotalInPaise = product.priceInPaise * entry.quantity;
    totalAmountInPaise += subtotalInPaise;

    previewItems.push({
      productId: product.id,
      productName: product.name,
      category: product.category,
      trackInventory: product.trackInventory,
      availableStock: product.trackInventory ? product.stockQuantity : null,
      quantity: entry.quantity,
      unitPriceInPaise: product.priceInPaise,
      subtotalInPaise,
    });
  }

  return {
    items: previewItems,
    totalAmountInPaise,
    itemCount: previewItems.reduce((sum, item) => sum + item.quantity, 0),
  };
}

export async function createOrder({
  customerId,
  customerName,
  paymentStatus = 'UNPAID',
  idempotencyKey,
  items,
}) {
  if (!idempotencyKey || !idempotencyKey.trim()) {
    throw new AppError('idempotencyKey is required', 400, 'VALIDATION_ERROR');
  }
  const cleanKey = idempotencyKey.trim();

  const existingBeforeTx = await prisma.order.findUnique({
    where: { idempotencyKey: cleanKey },
    include: ORDER_INCLUDE,
  });
  if (existingBeforeTx) {
    return { order: existingBeforeTx, idempotentReplay: true };
  }

  const combinedItems = combineOrderItems(items);
  const productIds = combinedItems.map((item) => item.productId);

  try {
    const order = await prisma.$transaction(async (tx) => {
      const existingInTx = await tx.order.findUnique({
        where: { idempotencyKey: cleanKey },
        include: ORDER_INCLUDE,
      });
      if (existingInTx) {
        return { order: existingInTx, idempotentReplay: true };
      }

      const products = await tx.product.findMany({
        where: { id: { in: productIds } },
      });
      const productMap = new Map(products.map((product) => [product.id, product]));

      const orderItemsData = [];
      const trackedDeductions = [];
      let totalAmountInPaise = 0;

      for (const entry of combinedItems) {
        const product = productMap.get(entry.productId);
        assertProductAvailable(product, entry.productId);

        if (product.trackInventory) {
          const updated = await tx.product.updateMany({
            where: {
              id: product.id,
              isActive: true,
              stockQuantity: { gte: entry.quantity },
            },
            data: {
              stockQuantity: { decrement: entry.quantity },
            },
          });

          if (updated.count === 0) {
            throw new AppError(
              `Insufficient stock for "${product.name}": requested ${entry.quantity}, available ${product.stockQuantity}`,
              400,
              'INSUFFICIENT_STOCK',
              {
                productId: product.id,
                productName: product.name,
                requestedQuantity: entry.quantity,
                availableStock: product.stockQuantity,
              },
            );
          }

          trackedDeductions.push({
            productId: product.id,
            quantity: entry.quantity,
          });
        }

        const subtotalInPaise = product.priceInPaise * entry.quantity;
        totalAmountInPaise += subtotalInPaise;

        orderItemsData.push({
          productId: product.id,
          productNameSnapshot: product.name,
          quantity: entry.quantity,
          unitPriceInPaise: product.priceInPaise,
          subtotalInPaise,
        });
      }

      const resolvedCustomer = await resolveCustomerInTx(tx, { customerId, customerName });

      const createdOrder = await tx.order.create({
        data: {
          customerId: resolvedCustomer.customerId,
          customerDisplayName: resolvedCustomer.customerDisplayName,
          totalAmountInPaise,
          paymentStatus,
          orderStatus: 'CONFIRMED',
          idempotencyKey: cleanKey,
          items: {
            create: orderItemsData,
          },
        },
        include: ORDER_INCLUDE,
      });

      for (const deduction of trackedDeductions) {
        await tx.stockMovement.create({
          data: {
            productId: deduction.productId,
            orderId: createdOrder.id,
            quantityChange: -deduction.quantity,
            movementType: MOVEMENT_TYPES.SALE,
            reason: `Order #${createdOrder.id} confirmed`,
          },
        });
      }

      return { order: createdOrder, idempotentReplay: false };
    });

    return order;
  } catch (error) {
    // Handle concurrent duplicate request racing on the unique idempotencyKey constraint.
    if (error?.code === 'P2002') {
      const winner = await prisma.order.findUnique({
        where: { idempotencyKey: cleanKey },
        include: ORDER_INCLUDE,
      });
      if (winner) {
        return { order: winner, idempotentReplay: true };
      }
    }
    throw error;
  }
}

export async function listOrders(filters = {}) {
  const { orderStatus, paymentStatus, search, limit = 50 } = filters;

  const orders = await prisma.order.findMany({
    where: {
      ...(orderStatus ? { orderStatus } : {}),
      ...(paymentStatus ? { paymentStatus } : {}),
    },
    include: ORDER_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
  });

  if (!search) {
    return orders;
  }

  const query = search.toLocaleLowerCase();
  return orders.filter((order) => {
    if (String(order.id).includes(query)) return true;
    if (order.customerDisplayName.toLocaleLowerCase().includes(query)) return true;
    return order.items.some((item) =>
      item.productNameSnapshot.toLocaleLowerCase().includes(query),
    );
  });
}

export async function getOrderById(id) {
  const order = await prisma.order.findUnique({
    where: { id },
    include: ORDER_INCLUDE,
  });

  if (!order) {
    throw new AppError(`Order with id ${id} not found`, 404, 'ORDER_NOT_FOUND');
  }

  return order;
}

export async function updateOrder(id, input) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id },
      include: ORDER_INCLUDE,
    });

    if (!existing) {
      throw new AppError(`Order with id ${id} not found`, 404, 'ORDER_NOT_FOUND');
    }

    if (existing.orderStatus === 'CANCELLED') {
      throw new AppError('Cancelled orders cannot be edited', 400, 'ORDER_ALREADY_CANCELLED');
    }

    const allocatedAmountInPaise = (existing.paymentAllocations || []).reduce(
      (sum, alloc) => sum + alloc.allocatedAmountInPaise,
      0,
    );

    if (
      allocatedAmountInPaise > 0 &&
      input.paymentStatus !== undefined &&
      input.paymentStatus !== existing.paymentStatus
    ) {
      throw new AppError(
        `Order #${id} has existing Khata payment allocations (${allocatedAmountInPaise} paise). Manage payments through the Khata ledger.`,
        409,
        'PAYMENT_RECONCILIATION_REQUIRED',
        { orderId: id, allocatedAmountInPaise },
      );
    }

    let nextCustomerId = existing.customerId;
    let nextCustomerDisplayName = existing.customerDisplayName;

    if (input.customerId !== undefined || input.customerName !== undefined) {
      const resolvedCustomer = await resolveCustomerInTx(tx, {
        customerId: input.customerId === null ? undefined : input.customerId,
        customerName: input.customerName,
      });
      if (allocatedAmountInPaise > 0 && resolvedCustomer.customerId !== existing.customerId) {
        throw new AppError(
          `Order #${id} has existing payment allocations and cannot be reassigned to another customer without manual reconciliation.`,
          409,
          'PAYMENT_RECONCILIATION_REQUIRED',
          { orderId: id, allocatedAmountInPaise },
        );
      }
      nextCustomerId = resolvedCustomer.customerId;
      nextCustomerDisplayName = resolvedCustomer.customerDisplayName;
    }

    let nextTotalAmountInPaise = existing.totalAmountInPaise;

    if (input.items !== undefined) {
      const combinedNewItems = combineOrderItems(input.items);
      const existingItemMap = new Map(existing.items.map((item) => [item.productId, item]));
      const newQtyMap = new Map(combinedNewItems.map((item) => [item.productId, item.quantity]));

      const allProductIds = Array.from(
        new Set([...existingItemMap.keys(), ...newQtyMap.keys()]),
      );
      const products = await tx.product.findMany({
        where: { id: { in: allProductIds } },
      });
      const productMap = new Map(products.map((product) => [product.id, product]));

      const nextItemsData = [];
      nextTotalAmountInPaise = 0;

      for (const productId of allProductIds) {
        const prevItem = existingItemMap.get(productId);
        const oldQty = prevItem?.quantity ?? 0;
        const newQty = newQtyMap.get(productId) ?? 0;
        const deltaQty = newQty - oldQty;
        const product = productMap.get(productId);

        if (!product) {
          throw new AppError(`Product with id ${productId} not found`, 404, 'PRODUCT_NOT_FOUND');
        }

        // New items or quantity increases on existing items require an active product.
        if ((!prevItem || deltaQty > 0) && !product.isActive) {
          throw new AppError(`Product "${product.name}" is inactive`, 400, 'PRODUCT_INACTIVE');
        }

        if (product.trackInventory && deltaQty !== 0) {
          if (deltaQty > 0) {
            const decremented = await tx.product.updateMany({
              where: {
                id: product.id,
                stockQuantity: { gte: deltaQty },
              },
              data: {
                stockQuantity: { decrement: deltaQty },
              },
            });

            if (decremented.count === 0) {
              throw new AppError(
                `Insufficient stock for "${product.name}": need ${deltaQty} additional units, available ${product.stockQuantity}`,
                400,
                'INSUFFICIENT_STOCK',
                {
                  productId: product.id,
                  productName: product.name,
                  additionalRequired: deltaQty,
                  availableStock: product.stockQuantity,
                },
              );
            }
          } else {
            await tx.product.update({
              where: { id: product.id },
              data: {
                stockQuantity: { increment: Math.abs(deltaQty) },
              },
            });
          }

          await tx.stockMovement.create({
            data: {
              productId: product.id,
              orderId: id,
              quantityChange: -deltaQty,
              movementType: MOVEMENT_TYPES.ORDER_EDIT,
              reason: `Order #${id} edited (qty ${oldQty} -> ${newQty})`,
            },
          });
        }

        if (newQty > 0) {
          // Preserve historical unit price and product name snapshot for existing items.
          const unitPriceInPaise = prevItem ? prevItem.unitPriceInPaise : product.priceInPaise;
          const productNameSnapshot = prevItem ? prevItem.productNameSnapshot : product.name;
          const subtotalInPaise = unitPriceInPaise * newQty;
          nextTotalAmountInPaise += subtotalInPaise;

          nextItemsData.push({
            productId: product.id,
            productNameSnapshot,
            quantity: newQty,
            unitPriceInPaise,
            subtotalInPaise,
          });
        }
      }

      if (allocatedAmountInPaise > 0 && nextTotalAmountInPaise < allocatedAmountInPaise) {
        throw new AppError(
          `Cannot reduce Order #${id} total (${nextTotalAmountInPaise} paise) below existing allocated payments (${allocatedAmountInPaise} paise). Manual payment resolution is required.`,
          409,
          'PAYMENT_RECONCILIATION_REQUIRED',
          {
            orderId: id,
            nextTotalAmountInPaise,
            allocatedAmountInPaise,
          },
        );
      }

      await tx.orderItem.deleteMany({ where: { orderId: id } });
      await tx.orderItem.createMany({
        data: nextItemsData.map((item) => ({
          orderId: id,
          ...item,
        })),
      });
    }

    const syncedPaymentStatus =
      allocatedAmountInPaise > 0
        ? nextTotalAmountInPaise === allocatedAmountInPaise
          ? 'PAID'
          : 'UNPAID'
        : input.paymentStatus;

    const updatedOrder = await tx.order.update({
      where: { id },
      data: {
        customerId: nextCustomerId,
        customerDisplayName: nextCustomerDisplayName,
        totalAmountInPaise: nextTotalAmountInPaise,
        ...(syncedPaymentStatus !== undefined ? { paymentStatus: syncedPaymentStatus } : {}),
      },
      include: ORDER_INCLUDE,
    });

    return updatedOrder;
  });
}

export async function cancelOrder(id) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id },
      include: {
        paymentAllocations: true,
        items: {
          include: {
            product: {
              select: {
                id: true,
                trackInventory: true,
              },
            },
          },
        },
      },
    });

    if (!existing) {
      throw new AppError(`Order with id ${id} not found`, 404, 'ORDER_NOT_FOUND');
    }

    const allocatedAmountInPaise = (existing.paymentAllocations || []).reduce(
      (sum, alloc) => sum + alloc.allocatedAmountInPaise,
      0,
    );

    if (allocatedAmountInPaise > 0) {
      throw new AppError(
        `Order #${id} has ${allocatedAmountInPaise} paise in recorded Khata payments and cannot be cancelled without manual payment resolution.`,
        409,
        'PAYMENT_RECONCILIATION_REQUIRED',
        { orderId: id, allocatedAmountInPaise },
      );
    }

    // Atomic conditional transition ensures stock is restored at most once.
    const claimed = await tx.order.updateMany({
      where: {
        id,
        orderStatus: 'CONFIRMED',
      },
      data: {
        orderStatus: 'CANCELLED',
      },
    });

    if (claimed.count === 0) {
      throw new AppError('Order is already cancelled', 409, 'ORDER_ALREADY_CANCELLED');
    }

    for (const item of existing.items) {
      if (item.product?.trackInventory) {
        await tx.product.update({
          where: { id: item.productId },
          data: {
            stockQuantity: { increment: item.quantity },
          },
        });

        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            orderId: id,
            quantityChange: item.quantity,
            movementType: MOVEMENT_TYPES.ORDER_CANCEL,
            reason: `Order #${id} cancelled`,
          },
        });
      }
    }

    return tx.order.findUnique({
      where: { id },
      include: ORDER_INCLUDE,
    });
  });
}
