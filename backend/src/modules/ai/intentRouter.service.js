import { AppError } from '../../middleware/errorHandler.js';
import { getOrderById, listOrders, previewOrder } from '../orders/orders.service.js';
import { listProducts } from '../products/products.service.js';
import { aiParsedCommandSchema } from './ai.schema.js';
import { matchCommandItems } from './productMatcher.service.js';

async function findTargetConfirmedOrder({ orderId, customerName }) {
  if (orderId) {
    const order = await getOrderById(orderId);
    if (order.orderStatus !== 'CONFIRMED') {
      return {
        status: 'ERROR',
        message: `Order #${order.id} is already ${order.orderStatus}.`,
        order: null,
        candidates: [],
      };
    }
    return { status: 'FOUND', order, candidates: [] };
  }

  if (customerName) {
    const confirmedOrders = await listOrders({ orderStatus: 'CONFIRMED', limit: 50 });
    const targetName = customerName.trim().toLocaleLowerCase();
    const matches = confirmedOrders.filter(
      (order) => order.customerDisplayName.trim().toLocaleLowerCase() === targetName,
    );
    if (matches.length === 1) {
      return { status: 'FOUND', order: matches[0], candidates: [] };
    }
    if (matches.length > 1) {
      return {
        status: 'AMBIGUOUS',
        message: `Multiple active orders found for "${customerName}". Please select the order ID.`,
        order: null,
        candidates: matches.map((o) => ({
          id: o.id,
          customerDisplayName: o.customerDisplayName,
          totalAmountInPaise: o.totalAmountInPaise,
          createdAt: o.createdAt,
        })),
      };
    }
  }

  return {
    status: 'NOT_FOUND',
    message: 'Could not identify which confirmed order to modify or cancel. Specify an order ID.',
    order: null,
    candidates: [],
  };
}

function summarizeClarifications(matchedItems) {
  const issues = matchedItems.filter((item) => item.status !== 'MATCHED');
  return {
    requiresClarification: issues.length > 0,
    unresolvedCount: issues.length,
  };
}

/**
 * Produces a non-mutating, human-confirmable execution preview using existing business services.
 */
export async function buildExecutionPreview(rawParsedCommand) {
  const parsedCommand = aiParsedCommandSchema.parse(rawParsedCommand);
  const { products: activeProducts } = await listProducts();
  const matchedItems = matchCommandItems(parsedCommand.items, activeProducts);
  const { requiresClarification } = summarizeClarifications(matchedItems);

  switch (parsedCommand.intent) {
    case 'CREATE_ORDER': {
      if (matchedItems.length === 0) {
        return {
          intent: 'CREATE_ORDER',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: 'No items were detected for the order.',
          customerName: parsedCommand.customerName,
          paymentStatus: parsedCommand.paymentStatus || 'UNPAID',
          matchedItems: [],
          billPreview: null,
          stockError: null,
        };
      }

      if (requiresClarification) {
        return {
          intent: 'CREATE_ORDER',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: 'Some items are unknown or ambiguous and need operator selection.',
          customerName: parsedCommand.customerName,
          paymentStatus: parsedCommand.paymentStatus || 'UNPAID',
          matchedItems,
          billPreview: null,
          stockError: null,
        };
      }

      try {
        const billPreview = await previewOrder({
          items: matchedItems.map((item) => ({
            productId: item.product.id,
            quantity: item.quantity,
          })),
        });

        return {
          intent: 'CREATE_ORDER',
          requiresConfirmation: true,
          requiresClarification: false,
          clarificationReason: null,
          customerName: parsedCommand.customerName,
          paymentStatus: parsedCommand.paymentStatus || 'UNPAID',
          matchedItems,
          billPreview,
          stockError: null,
        };
      } catch (error) {
        if (error instanceof AppError && error.code === 'INSUFFICIENT_STOCK') {
          return {
            intent: 'CREATE_ORDER',
            requiresConfirmation: false,
            requiresClarification: true,
            clarificationReason: error.message,
            customerName: parsedCommand.customerName,
            paymentStatus: parsedCommand.paymentStatus || 'UNPAID',
            matchedItems,
            billPreview: null,
            stockError: error.details || { message: error.message },
          };
        }
        throw error;
      }
    }

    case 'MODIFY_ORDER': {
      const target = await findTargetConfirmedOrder({
        orderId: parsedCommand.orderId,
        customerName: parsedCommand.customerName,
      });

      if (target.status !== 'FOUND') {
        return {
          intent: 'MODIFY_ORDER',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: target.message,
          targetOrder: null,
          orderCandidates: target.candidates,
          matchedItems,
          proposedItems: [],
        };
      }

      if (requiresClarification) {
        return {
          intent: 'MODIFY_ORDER',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: 'Resolve ambiguous or unknown items before editing the order.',
          targetOrder: target.order,
          orderCandidates: [],
          matchedItems,
          proposedItems: [],
        };
      }

      // Compute proposed new order items map from existing order + requested changes
      const itemQtyMap = new Map(
        target.order.items.map((item) => [
          item.productId,
          {
            productId: item.productId,
            productName: item.productNameSnapshot,
            quantity: item.quantity,
            unitPriceInPaise: item.unitPriceInPaise,
          },
        ]),
      );

      for (const matched of matchedItems) {
        const pid = matched.product.id;
        const current = itemQtyMap.get(pid);
        const action = matched.action || 'SET';

        if (action === 'REMOVE') {
          itemQtyMap.delete(pid);
        } else if (action === 'ADD') {
          const nextQty = (current?.quantity ?? 0) + matched.quantity;
          itemQtyMap.set(pid, {
            productId: pid,
            productName: current?.productName || matched.product.name,
            quantity: nextQty,
            unitPriceInPaise: current?.unitPriceInPaise ?? matched.product.priceInPaise,
          });
        } else {
          itemQtyMap.set(pid, {
            productId: pid,
            productName: current?.productName || matched.product.name,
            quantity: matched.quantity,
            unitPriceInPaise: current?.unitPriceInPaise ?? matched.product.priceInPaise,
          });
        }
      }

      const proposedItems = Array.from(itemQtyMap.values()).map((entry) => ({
        ...entry,
        subtotalInPaise: entry.unitPriceInPaise * entry.quantity,
      }));
      const proposedTotalInPaise = proposedItems.reduce(
        (sum, entry) => sum + entry.subtotalInPaise,
        0,
      );

      return {
        intent: 'MODIFY_ORDER',
        requiresConfirmation: proposedItems.length > 0,
        requiresClarification: proposedItems.length === 0,
        clarificationReason:
          proposedItems.length === 0
            ? 'Edit would leave zero items in the order. Cancel the order instead.'
            : null,
        targetOrder: target.order,
        orderCandidates: [],
        matchedItems,
        proposedItems,
        proposedTotalInPaise,
      };
    }

    case 'CANCEL_ORDER': {
      const target = await findTargetConfirmedOrder({
        orderId: parsedCommand.orderId,
        customerName: parsedCommand.customerName,
      });

      return {
        intent: 'CANCEL_ORDER',
        requiresConfirmation: target.status === 'FOUND',
        requiresClarification: target.status !== 'FOUND',
        clarificationReason: target.status === 'FOUND' ? null : target.message,
        targetOrder: target.order,
        orderCandidates: target.candidates,
      };
    }

    case 'RESTOCK_PRODUCT': {
      const invalidNonTracked = matchedItems.find(
        (item) => item.status === 'MATCHED' && !item.product.trackInventory,
      );
      if (invalidNonTracked) {
        return {
          intent: 'RESTOCK_PRODUCT',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: `"${invalidNonTracked.product.name}" is a freshly prepared item and does not track finished stock.`,
          matchedItems,
          reason: parsedCommand.reason || 'Voice restock',
        };
      }

      return {
        intent: 'RESTOCK_PRODUCT',
        requiresConfirmation: !requiresClarification && matchedItems.length > 0,
        requiresClarification: requiresClarification || matchedItems.length === 0,
        clarificationReason:
          matchedItems.length === 0
            ? 'Specify which packaged product and quantity to restock.'
            : requiresClarification
              ? 'Resolve ambiguous or unknown product before restocking.'
              : null,
        matchedItems,
        reason: parsedCommand.reason || 'Voice restock',
      };
    }

    case 'CHECK_STOCK': {
      return {
        intent: 'CHECK_STOCK',
        requiresConfirmation: false,
        requiresClarification,
        clarificationReason: requiresClarification
          ? 'Some requested products were ambiguous or not found in the catalogue.'
          : null,
        matchedItems,
      };
    }

    case 'UNKNOWN':
    default: {
      return {
        intent: 'UNKNOWN',
        requiresConfirmation: false,
        requiresClarification: true,
        clarificationReason:
          parsedCommand.clarificationNeeded ||
          'Command was not understood. Please edit the text or create the order manually.',
        matchedItems,
      };
    }
  }
}
