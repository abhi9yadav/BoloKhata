import { prisma } from '../../config/database.js';
import { AppError } from '../../middleware/errorHandler.js';

export const ALLOCATION_RULE = 'FIFO_OLDEST_ORDER_FIRST';

/**
 * Calculates customer credit balance strictly from confirmed orders, payment allocations, and payments.
 * - Paid counter orders (paymentStatus = PAID with zero allocations) do not increase balance.
 * - Cancelled orders do not increase balance.
 * - Unpaid orders and partially allocated credit orders contribute remaining due.
 */
export function computeCustomerBalance(customer, orders = [], payments = []) {
  const confirmedOrders = orders.filter((order) => order.orderStatus === 'CONFIRMED');

  let totalCreditInPaise = 0;
  let outstandingBalanceInPaise = 0;
  let unpaidOrderCount = 0;
  const unpaidOrders = [];

  for (const order of confirmedOrders) {
    const allocations = order.paymentAllocations || [];
    const allocatedInPaise = allocations.reduce(
      (sum, alloc) => sum + alloc.allocatedAmountInPaise,
      0,
    );
    const isCreditOrder = order.paymentStatus === 'UNPAID' || allocations.length > 0;

    if (isCreditOrder) {
      totalCreditInPaise += order.totalAmountInPaise;
    }

    if (order.paymentStatus === 'UNPAID') {
      const remainingDueInPaise = Math.max(0, order.totalAmountInPaise - allocatedInPaise);
      if (remainingDueInPaise > 0) {
        outstandingBalanceInPaise += remainingDueInPaise;
        unpaidOrderCount += 1;
        unpaidOrders.push({
          id: order.id,
          totalAmountInPaise: order.totalAmountInPaise,
          allocatedInPaise,
          remainingDueInPaise,
          createdAt: order.createdAt,
        });
      }
    }
  }

  const totalPaidInPaise = payments.reduce((sum, payment) => sum + payment.amountInPaise, 0);

  return {
    customerId: customer.id,
    customerName: customer.name,
    phone: customer.phone || null,
    identifier: customer.identifier || null,
    totalCreditInPaise,
    totalPaidInPaise,
    outstandingBalanceInPaise,
    unpaidOrderCount,
    unpaidOrders,
    allocationRule: ALLOCATION_RULE,
  };
}

export async function createCustomer({ name, phone, identifier }) {
  const trimmedName = name.trim();
  const customer = await prisma.customer.create({
    data: {
      name: trimmedName,
      normalizedName: trimmedName.toLocaleLowerCase(),
      phone: phone?.trim() || null,
      identifier: identifier?.trim() || null,
    },
  });

  return {
    ...customer,
    totalCreditInPaise: 0,
    totalPaidInPaise: 0,
    outstandingBalanceInPaise: 0,
    unpaidOrderCount: 0,
  };
}

export async function listCustomers(filters = {}) {
  const { search, withBalanceOnly = false } = filters;

  const customers = await prisma.customer.findMany({
    include: {
      orders: {
        where: { orderStatus: 'CONFIRMED' },
        include: { paymentAllocations: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
      payments: {
        orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
      },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

  let rows = customers.map((customer) => {
    const balance = computeCustomerBalance(customer, customer.orders, customer.payments);
    const lastOrderAt = customer.orders.length
      ? customer.orders[customer.orders.length - 1].createdAt
      : null;
    const lastPaymentAt = customer.payments.length ? customer.payments[0].timestamp : null;
    const lastActivityAt =
      lastOrderAt && lastPaymentAt
        ? new Date(lastOrderAt) > new Date(lastPaymentAt)
          ? lastOrderAt
          : lastPaymentAt
        : lastOrderAt || lastPaymentAt || customer.createdAt;

    return {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      identifier: customer.identifier,
      createdAt: customer.createdAt,
      totalCreditInPaise: balance.totalCreditInPaise,
      totalPaidInPaise: balance.totalPaidInPaise,
      outstandingBalanceInPaise: balance.outstandingBalanceInPaise,
      unpaidOrderCount: balance.unpaidOrderCount,
      lastActivityAt,
    };
  });

  if (withBalanceOnly) {
    rows = rows.filter((row) => row.outstandingBalanceInPaise > 0);
  }

  if (search) {
    const query = search.toLocaleLowerCase();
    rows = rows.filter(
      (row) =>
        row.name.toLocaleLowerCase().includes(query) ||
        (row.phone && row.phone.toLocaleLowerCase().includes(query)) ||
        (row.identifier && row.identifier.toLocaleLowerCase().includes(query)),
    );
  }

  return rows;
}

export async function getCustomerBalance(customerId) {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    include: {
      orders: {
        where: { orderStatus: 'CONFIRMED' },
        include: { paymentAllocations: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
      payments: true,
    },
  });

  if (!customer) {
    throw new AppError(`Customer with id ${customerId} not found`, 404, 'CUSTOMER_NOT_FOUND');
  }

  return computeCustomerBalance(customer, customer.orders, customer.payments);
}

export async function getCustomerLedger(customerId) {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    include: {
      orders: {
        include: {
          items: { orderBy: { id: 'asc' } },
          paymentAllocations: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
      payments: {
        include: {
          allocations: { orderBy: { orderId: 'asc' } },
        },
        orderBy: [{ timestamp: 'asc' }, { id: 'asc' }],
      },
    },
  });

  if (!customer) {
    throw new AppError(`Customer with id ${customerId} not found`, 404, 'CUSTOMER_NOT_FOUND');
  }

  const balance = computeCustomerBalance(customer, customer.orders, customer.payments);

  const rawEvents = [];

  for (const order of customer.orders) {
    const allocatedInPaise = (order.paymentAllocations || []).reduce(
      (sum, alloc) => sum + alloc.allocatedAmountInPaise,
      0,
    );
    const isCounterPaid =
      order.orderStatus === 'CONFIRMED' &&
      order.paymentStatus === 'PAID' &&
      order.paymentAllocations.length === 0;

    let balanceDeltaInPaise = 0;
    if (order.orderStatus === 'CONFIRMED' && !isCounterPaid) {
      balanceDeltaInPaise = order.totalAmountInPaise;
    }

    rawEvents.push({
      entryId: `order-${order.id}`,
      type:
        order.orderStatus === 'CANCELLED'
          ? 'CANCELLED_ORDER'
          : isCounterPaid
            ? 'PAID_ORDER'
            : 'CREDIT_ORDER',
      timestamp: order.createdAt,
      orderId: order.id,
      amountInPaise: order.totalAmountInPaise,
      allocatedInPaise,
      balanceDeltaInPaise,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      items: order.items.map((item) => ({
        productName: item.productNameSnapshot,
        quantity: item.quantity,
        subtotalInPaise: item.subtotalInPaise,
      })),
    });
  }

  for (const payment of customer.payments) {
    rawEvents.push({
      entryId: `payment-${payment.id}`,
      type: 'PAYMENT',
      timestamp: payment.timestamp,
      paymentId: payment.id,
      amountInPaise: payment.amountInPaise,
      paymentMethod: payment.paymentMethod,
      notes: payment.notes,
      balanceDeltaInPaise: -payment.amountInPaise,
      allocations: payment.allocations.map((alloc) => ({
        orderId: alloc.orderId,
        allocatedAmountInPaise: alloc.allocatedAmountInPaise,
      })),
    });
  }

  rawEvents.sort((a, b) => {
    const diff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
    if (diff !== 0) return diff;
    return a.entryId.localeCompare(b.entryId);
  });

  let runningBalance = 0;
  const chronological = rawEvents.map((event) => {
    runningBalance += event.balanceDeltaInPaise;
    return {
      ...event,
      runningBalanceInPaise: runningBalance,
    };
  });

  return {
    customer: {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      identifier: customer.identifier,
      createdAt: customer.createdAt,
    },
    balance,
    ledgerEntries: [...chronological].reverse(),
  };
}

export async function recordCustomerPayment(
  customerId,
  { amountInPaise, paymentMethod = 'CASH', idempotencyKey, notes },
) {
  if (!idempotencyKey || !idempotencyKey.trim()) {
    throw new AppError('idempotencyKey is required', 400, 'VALIDATION_ERROR');
  }
  const cleanKey = idempotencyKey.trim();

  const existingBeforeTx = await prisma.payment.findUnique({
    where: { idempotencyKey: cleanKey },
    include: { allocations: { orderBy: { orderId: 'asc' } } },
  });
  if (existingBeforeTx) {
    if (existingBeforeTx.customerId !== customerId) {
      throw new AppError(
        'Idempotency key was already used for a different customer',
        409,
        'IDEMPOTENCY_KEY_CONFLICT',
      );
    }
    const balance = await getCustomerBalance(customerId);
    return {
      payment: existingBeforeTx,
      balance,
      idempotentReplay: true,
    };
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({
        where: { id: customerId },
        include: {
          orders: {
            where: { orderStatus: 'CONFIRMED' },
            include: { paymentAllocations: true },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
          payments: true,
        },
      });

      if (!customer) {
        throw new AppError(`Customer with id ${customerId} not found`, 404, 'CUSTOMER_NOT_FOUND');
      }

      const existingInTx = await tx.payment.findUnique({
        where: { idempotencyKey: cleanKey },
        include: { allocations: { orderBy: { orderId: 'asc' } } },
      });
      if (existingInTx) {
        if (existingInTx.customerId !== customerId) {
          throw new AppError(
            'Idempotency key was already used for a different customer',
            409,
            'IDEMPOTENCY_KEY_CONFLICT',
          );
        }
        const balance = computeCustomerBalance(customer, customer.orders, customer.payments);
        return {
          payment: existingInTx,
          balance,
          idempotentReplay: true,
        };
      }

      const currentBalance = computeCustomerBalance(customer, customer.orders, customer.payments);
      if (currentBalance.outstandingBalanceInPaise <= 0) {
        throw new AppError(
          `Customer "${customer.name}" has no outstanding balance`,
          400,
          'OVERPAYMENT_NOT_ALLOWED',
          {
            outstandingBalanceInPaise: 0,
            attemptedAmountInPaise: amountInPaise,
          },
        );
      }

      if (amountInPaise > currentBalance.outstandingBalanceInPaise) {
        throw new AppError(
          `Payment of ${amountInPaise} paise exceeds outstanding balance of ${currentBalance.outstandingBalanceInPaise} paise`,
          400,
          'OVERPAYMENT_NOT_ALLOWED',
          {
            outstandingBalanceInPaise: currentBalance.outstandingBalanceInPaise,
            attemptedAmountInPaise: amountInPaise,
          },
        );
      }

      const createdPayment = await tx.payment.create({
        data: {
          customerId,
          amountInPaise,
          paymentMethod,
          idempotencyKey: cleanKey,
          notes: notes?.trim() || null,
        },
      });

      let remainingToAllocate = amountInPaise;
      const allocationsToCreate = [];

      // FIFO allocation: oldest unpaid confirmed orders first
      for (const unpaidOrder of currentBalance.unpaidOrders) {
        if (remainingToAllocate <= 0) break;

        const allocate = Math.min(remainingToAllocate, unpaidOrder.remainingDueInPaise);
        if (allocate > 0) {
          allocationsToCreate.push({
            paymentId: createdPayment.id,
            orderId: unpaidOrder.id,
            allocatedAmountInPaise: allocate,
          });

          if (allocate === unpaidOrder.remainingDueInPaise) {
            await tx.order.update({
              where: { id: unpaidOrder.id },
              data: { paymentStatus: 'PAID' },
            });
          }

          remainingToAllocate -= allocate;
        }
      }

      if (allocationsToCreate.length > 0) {
        await tx.paymentAllocation.createMany({
          data: allocationsToCreate,
        });
      }

      const paymentWithAllocations = await tx.payment.findUnique({
        where: { id: createdPayment.id },
        include: { allocations: { orderBy: { orderId: 'asc' } } },
      });

      const refreshedCustomer = await tx.customer.findUnique({
        where: { id: customerId },
        include: {
          orders: {
            where: { orderStatus: 'CONFIRMED' },
            include: { paymentAllocations: true },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
          payments: true,
        },
      });

      const updatedBalance = computeCustomerBalance(
        refreshedCustomer,
        refreshedCustomer.orders,
        refreshedCustomer.payments,
      );

      return {
        payment: paymentWithAllocations,
        balance: updatedBalance,
        idempotentReplay: false,
      };
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      const winner = await prisma.payment.findUnique({
        where: { idempotencyKey: cleanKey },
        include: { allocations: { orderBy: { orderId: 'asc' } } },
      });
      if (winner) {
        if (winner.customerId !== customerId) {
          throw new AppError(
            'Idempotency key was already used for a different customer',
            409,
            'IDEMPOTENCY_KEY_CONFLICT',
          );
        }
        const balance = await getCustomerBalance(customerId);
        return {
          payment: winner,
          balance,
          idempotentReplay: true,
        };
      }
    }
    throw error;
  }
}

export async function listOutstandingCustomers() {
  const customers = await listCustomers({ withBalanceOnly: true });
  customers.sort(
    (a, b) => b.outstandingBalanceInPaise - a.outstandingBalanceInPaise || a.name.localeCompare(b.name),
  );
  const totalOutstandingInPaise = customers.reduce(
    (sum, customer) => sum + customer.outstandingBalanceInPaise,
    0,
  );

  return {
    customers,
    totalOutstandingInPaise,
    customerCount: customers.length,
    allocationRule: ALLOCATION_RULE,
  };
}
