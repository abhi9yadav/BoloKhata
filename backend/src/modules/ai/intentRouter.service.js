import { prisma } from '../../config/database.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  getCustomerBalance,
  listCustomers,
  listOutstandingCustomers,
} from '../customers/customers.service.js';
import { listLowStockProducts } from '../inventory/inventory.service.js';
import { getOrderById, listOrders, previewOrder } from '../orders/orders.service.js';
import { listProducts } from '../products/products.service.js';
import { aiParsedCommandSchema } from './ai.schema.js';
import { suggestMultilingualAliases } from './aliasSuggester.js';
import { matchCommandItems, matchProductPhrase } from './productMatcher.service.js';

async function resolveTargetCustomer({ customerId, customerName }) {
  const allCustomers = await listCustomers();

  if (customerId) {
    const found = allCustomers.find((c) => c.id === customerId);
    if (!found) {
      return {
        status: 'NOT_FOUND',
        message: `Customer #${customerId} not found.`,
        customer: null,
        candidates: [],
      };
    }
    return { status: 'FOUND', customer: found, candidates: [] };
  }

  if (!customerName) {
    return {
      status: 'MISSING',
      message: 'Please specify the customer name.',
      customer: null,
      candidates: [],
    };
  }

  const target = customerName.trim().toLocaleLowerCase();
  const exactMatches = allCustomers.filter(
    (c) => c.name.trim().toLocaleLowerCase() === target,
  );

  if (exactMatches.length === 1) {
    return { status: 'FOUND', customer: exactMatches[0], candidates: [] };
  }
  if (exactMatches.length > 1) {
    return {
      status: 'AMBIGUOUS',
      message: `Multiple customers named "${customerName}" exist. Please select which customer.`,
      customer: null,
      candidates: exactMatches,
    };
  }

  const partialMatches = allCustomers.filter((c) =>
    c.name.trim().toLocaleLowerCase().includes(target),
  );
  if (partialMatches.length === 1) {
    return { status: 'FOUND', customer: partialMatches[0], candidates: [] };
  }
  if (partialMatches.length > 1) {
    return {
      status: 'AMBIGUOUS',
      message: `Multiple customers match "${customerName}". Please select which customer.`,
      customer: null,
      candidates: partialMatches,
    };
  }

  return {
    status: 'NOT_FOUND',
    message: `No customer named "${customerName}" found in Khata.`,
    customer: null,
    candidates: [],
  };
}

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

function formatRupeesText(paise) {
  const rupees = Number(paise || 0) / 100;
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
}

function getIstTodayRange() {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const nowIst = new Date(Date.now() + istOffsetMs);
  const year = nowIst.getUTCFullYear();
  const month = nowIst.getUTCMonth();
  const day = nowIst.getUTCDate();
  const startUtc = new Date(Date.UTC(year, month, day, 0, 0, 0, 0) - istOffsetMs);
  const endUtc = new Date(Date.UTC(year, month, day, 23, 59, 59, 999) - istOffsetMs);
  return { startUtc, endUtc };
}

function inferCategoryForProduct(productName) {
  const lower = String(productName || '').toLocaleLowerCase();
  if (/lassi|coke|cola|pepsi|sprite|fanta|chai|tea|coffee|milk|doodh|water|pani|juice|fizz|sting|drink/.test(lower)) {
    return 'Beverages';
  }
  if (/paratha|maggi|rice|chowmein|samosa|egg|anda|poha|bread|omelette/.test(lower)) {
    return 'Fresh Food';
  }
  if (/chips|lays|kurkure|biscuit|namkeen|chocolate|wafer/.test(lower)) {
    return 'Packaged Snacks';
  }
  return 'Other';
}

function buildRestockItems(matchedItems) {
  return matchedItems.map((item) => {
    if (item.status !== 'MATCHED' || !item.product) {
      return {
        rawProductName: item.rawProductName,
        status: item.status,
        product: null,
        candidates: item.candidates || [],
        unitType: item.unitType || 'UNIT',
        packUnitLabel: item.packUnitLabel || null,
        inputQuantity: item.quantity,
        resolvedUnits: null,
        previousStock: null,
        incomingQuantity: null,
        resultingStock: null,
        missingPackSize: false,
        nonTracked: false,
      };
    }

    const { product } = item;
    if (!product.trackInventory) {
      return {
        rawProductName: item.rawProductName,
        status: item.status,
        product,
        candidates: [],
        unitType: item.unitType || 'UNIT',
        packUnitLabel: item.packUnitLabel || null,
        inputQuantity: item.quantity,
        resolvedUnits: null,
        previousStock: product.stockQuantity,
        incomingQuantity: null,
        resultingStock: product.stockQuantity,
        missingPackSize: false,
        nonTracked: true,
      };
    }

    const isPack = item.unitType === 'PACK';
    const unitsPerPack = product.unitsPerPack;
    if (isPack && (!unitsPerPack || unitsPerPack <= 0)) {
      return {
        rawProductName: item.rawProductName,
        status: item.status,
        product,
        candidates: [],
        unitType: 'PACK',
        packUnitLabel: item.packUnitLabel || 'pack',
        inputQuantity: item.quantity,
        resolvedUnits: null,
        previousStock: product.stockQuantity,
        incomingQuantity: null,
        resultingStock: null,
        missingPackSize: true,
        nonTracked: false,
      };
    }

    const resolvedUnits = isPack ? item.quantity * unitsPerPack : item.quantity;
    return {
      rawProductName: item.rawProductName,
      status: item.status,
      product,
      candidates: [],
      unitType: isPack ? 'PACK' : 'UNIT',
      packUnitLabel: isPack ? item.packUnitLabel || 'pack' : null,
      inputQuantity: item.quantity,
      resolvedUnits,
      previousStock: product.stockQuantity,
      incomingQuantity: resolvedUnits,
      resultingStock: product.stockQuantity + resolvedUnits,
      missingPackSize: false,
      nonTracked: false,
    };
  });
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

    case 'CREATE_PRODUCT': {
      const productName = parsedCommand.productName || matchedItems[0]?.rawProductName || null;
      const existingMatch = productName ? matchProductPhrase(productName, activeProducts) : null;
      const isDuplicate =
        existingMatch &&
        existingMatch.status === 'MATCHED' &&
        (existingMatch.matchType === 'EXACT_NAME' || existingMatch.matchType === 'EXACT_ALIAS');

      if (isDuplicate) {
        return {
          intent: 'CREATE_PRODUCT',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: `"${existingMatch.product.name}" already exists in the catalogue. Restock or update price instead.`,
          duplicateProduct: existingMatch.product,
          draftProduct: null,
          spokenResponseHi: `${existingMatch.product.name} पहले से लिस्ट में मौजूद है।`,
        };
      }

      const missingFields = [];
      if (!productName) missingFields.push('productName');
      if (parsedCommand.priceInPaise === null || parsedCommand.priceInPaise === undefined) {
        missingFields.push('priceInPaise');
      }

      const suggestedAliases = productName
        ? suggestMultilingualAliases(productName, parsedCommand.suggestedAliases)
        : [];
      const trackInventory =
        parsedCommand.trackInventory !== null && parsedCommand.trackInventory !== undefined
          ? parsedCommand.trackInventory
          : true;
      const stockQuantity = parsedCommand.initialStock ?? 0;

      const draftProduct = {
        name: productName || '',
        category: parsedCommand.category || inferCategoryForProduct(productName),
        priceInPaise: parsedCommand.priceInPaise ?? null,
        stockQuantity: trackInventory ? stockQuantity : 0,
        lowStockThreshold: 5,
        trackInventory,
        unit: parsedCommand.unit || 'piece',
        unitsPerPack: null,
        aliases: suggestedAliases,
      };

      const needsInfo = missingFields.length > 0;
      return {
        intent: 'CREATE_PRODUCT',
        requiresConfirmation: !needsInfo,
        requiresClarification: needsInfo,
        clarificationReason: needsInfo
          ? `Missing required product details: ${missingFields
              .map((f) => (f === 'priceInPaise' ? 'selling price' : 'product name'))
              .join(', ')}. Please fill them before confirming.`
          : null,
        missingFields,
        duplicateProduct: null,
        draftProduct,
        spokenResponseHi: needsInfo
          ? 'नया प्रोडक्ट जोड़ने के लिए नाम और कीमत बताएं।'
          : `नया प्रोडक्ट ${draftProduct.name}, ₹${formatRupeesText(draftProduct.priceInPaise)} की दर से ${draftProduct.stockQuantity} ${draftProduct.unit} जोड़ने के लिए कन्फर्म करें।`,
      };
    }

    case 'RESTOCK_PRODUCT':
    case 'RESTOCK_MULTIPLE_PRODUCTS': {
      const restockItems = buildRestockItems(matchedItems);
      const nonTrackedItem = restockItems.find((item) => item.nonTracked);
      const missingPackItem = restockItems.find((item) => item.missingPackSize);
      const unresolvedItem = restockItems.find((item) => item.status !== 'MATCHED');

      let clarificationReason = null;
      if (restockItems.length === 0) {
        clarificationReason = 'Specify which packaged product and quantity to restock.';
      } else if (nonTrackedItem) {
        clarificationReason = `"${nonTrackedItem.product.name}" is freshly prepared and does not track finished stock.`;
      } else if (missingPackItem) {
        clarificationReason = `Pack size (units per ${missingPackItem.packUnitLabel || 'pack'}) is not set for "${missingPackItem.product.name}". Enter units per pack to continue.`;
      } else if (unresolvedItem) {
        clarificationReason = 'Resolve unknown or ambiguous product(s) before restocking.';
      }

      const ready = !clarificationReason && restockItems.length > 0;
      return {
        intent: parsedCommand.intent,
        requiresConfirmation: ready,
        requiresClarification: !ready,
        clarificationReason,
        matchedItems,
        restockItems,
        reason: parsedCommand.reason || 'Voice restock',
        spokenResponseHi: ready
          ? `${restockItems.map((i) => `${i.product.name} (+${i.incomingQuantity})`).join(', ')} स्टॉक बढ़ाने के लिए कन्फर्म करें।`
          : clarificationReason,
      };
    }

    case 'UPDATE_PRODUCT_PRICE': {
      const targetItem = matchedItems[0] || null;
      const newPriceInPaise = parsedCommand.priceInPaise;

      if (!targetItem || targetItem.status !== 'MATCHED') {
        return {
          intent: 'UPDATE_PRODUCT_PRICE',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: targetItem
            ? `Resolve product "${targetItem.rawProductName}" before updating price.`
            : 'Specify which product price to update.',
          matchedItems,
          priceUpdatePreview: null,
        };
      }

      if (newPriceInPaise === null || newPriceInPaise === undefined || newPriceInPaise < 0) {
        return {
          intent: 'UPDATE_PRODUCT_PRICE',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: `Specify the new selling price in rupees for "${targetItem.product.name}".`,
          matchedItems,
          priceUpdatePreview: {
            productId: targetItem.product.id,
            productName: targetItem.product.name,
            unit: targetItem.product.unit,
            currentPriceInPaise: targetItem.product.priceInPaise,
            newPriceInPaise: null,
          },
        };
      }

      return {
        intent: 'UPDATE_PRODUCT_PRICE',
        requiresConfirmation: true,
        requiresClarification: false,
        clarificationReason: null,
        matchedItems,
        reason: parsedCommand.reason || 'Voice price update',
        priceUpdatePreview: {
          productId: targetItem.product.id,
          productName: targetItem.product.name,
          unit: targetItem.product.unit,
          currentPriceInPaise: targetItem.product.priceInPaise,
          newPriceInPaise,
          historicalPricesPreserved: true,
        },
        spokenResponseHi: `${targetItem.product.name} की कीमत ₹${formatRupeesText(targetItem.product.priceInPaise)} से बदलकर ₹${formatRupeesText(newPriceInPaise)} करने के लिए कन्फर्म करें।`,
      };
    }

    case 'ADJUST_STOCK': {
      const targetItem = matchedItems[0] || null;
      if (!targetItem || targetItem.status !== 'MATCHED') {
        return {
          intent: 'ADJUST_STOCK',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: targetItem
            ? `Resolve product "${targetItem.rawProductName}" before adjusting stock.`
            : 'Specify which product stock to adjust.',
          matchedItems,
          stockAdjustmentPreview: null,
        };
      }

      const { product } = targetItem;
      if (!product.trackInventory) {
        return {
          intent: 'ADJUST_STOCK',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: `"${product.name}" does not track finished inventory.`,
          matchedItems,
          stockAdjustmentPreview: null,
        };
      }

      const targetQuantity = parsedCommand.initialStock ?? targetItem.quantity;
      if (targetQuantity === null || targetQuantity === undefined || targetQuantity < 0) {
        return {
          intent: 'ADJUST_STOCK',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: `Specify the exact stock count for "${product.name}".`,
          matchedItems,
          stockAdjustmentPreview: null,
        };
      }

      return {
        intent: 'ADJUST_STOCK',
        requiresConfirmation: true,
        requiresClarification: false,
        clarificationReason: null,
        matchedItems,
        reason: parsedCommand.reason || 'Voice stock adjustment',
        stockAdjustmentPreview: {
          productId: product.id,
          productName: product.name,
          mode: 'SET_ABSOLUTE',
          unit: product.unit,
          previousStock: product.stockQuantity,
          newStock: targetQuantity,
          delta: targetQuantity - product.stockQuantity,
        },
        spokenResponseHi: `${product.name} का स्टॉक ${product.stockQuantity} से बदलकर ${targetQuantity} ${product.unit} करने के लिए कन्फर्म करें।`,
      };
    }

    case 'REMOVE_DAMAGED_STOCK': {
      const targetItem = matchedItems[0] || null;
      if (!targetItem || targetItem.status !== 'MATCHED') {
        return {
          intent: 'REMOVE_DAMAGED_STOCK',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: targetItem
            ? `Resolve product "${targetItem.rawProductName}" before removing damaged stock.`
            : 'Specify which damaged product and quantity to remove.',
          matchedItems,
          stockAdjustmentPreview: null,
        };
      }

      const { product } = targetItem;
      if (!product.trackInventory) {
        return {
          intent: 'REMOVE_DAMAGED_STOCK',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: `"${product.name}" does not track finished inventory.`,
          matchedItems,
          stockAdjustmentPreview: null,
        };
      }

      const damagedQty = targetItem.quantity;
      if (damagedQty > product.stockQuantity) {
        return {
          intent: 'REMOVE_DAMAGED_STOCK',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: `Cannot remove ${damagedQty} damaged units of "${product.name}": only ${product.stockQuantity} ${product.unit} currently in stock.`,
          matchedItems,
          stockAdjustmentPreview: {
            productId: product.id,
            productName: product.name,
            mode: 'REMOVE_DAMAGED',
            unit: product.unit,
            previousStock: product.stockQuantity,
            damagedQuantity: damagedQty,
            newStock: null,
          },
        };
      }

      const newStock = product.stockQuantity - damagedQty;
      return {
        intent: 'REMOVE_DAMAGED_STOCK',
        requiresConfirmation: true,
        requiresClarification: false,
        clarificationReason: null,
        matchedItems,
        reason: parsedCommand.reason || 'Damaged stock deduction',
        stockAdjustmentPreview: {
          productId: product.id,
          productName: product.name,
          mode: 'REMOVE_DAMAGED',
          unit: product.unit,
          previousStock: product.stockQuantity,
          damagedQuantity: damagedQty,
          newStock,
        },
        spokenResponseHi: `${product.name} के ${damagedQty} खराब ${product.unit} घटाने के लिए कन्फर्म करें (नया स्टॉक: ${newStock})।`,
      };
    }

    case 'CHECK_STOCK': {
      const matchedOnly = matchedItems.filter((item) => item.status === 'MATCHED');
      const spokenResponseHi =
        matchedOnly.length > 0 && !requiresClarification
          ? matchedOnly
              .map((item) =>
                item.product.trackInventory
                  ? `${item.product.name} का स्टॉक ${item.product.stockQuantity} ${item.product.unit} बचा है।`
                  : `${item.product.name} फ्रेश आइटम है (तुरंत बनता है)।`,
              )
              .join(' ')
          : null;

      return {
        intent: 'CHECK_STOCK',
        requiresConfirmation: false,
        requiresClarification,
        clarificationReason: requiresClarification
          ? 'Some requested products were ambiguous or not found in the catalogue.'
          : null,
        matchedItems,
        spokenResponseHi,
      };
    }

    case 'CHECK_LOW_STOCK': {
      const lowStockItems = await listLowStockProducts();
      const spokenResponseHi =
        lowStockItems.length === 0
          ? 'अभी कोई भी सामान कम स्टॉक में नहीं है।'
          : `${lowStockItems.length} आइटम कम स्टॉक में हैं: ${lowStockItems
              .slice(0, 5)
              .map((item) => `${item.name} (${item.stockQuantity})`)
              .join(', ')}।`;

      return {
        intent: 'CHECK_LOW_STOCK',
        requiresConfirmation: false,
        requiresClarification: false,
        clarificationReason: null,
        lowStockItems,
        spokenResponseHi,
      };
    }

    case 'GET_DAILY_SALES': {
      const { startUtc, endUtc } = getIstTodayRange();
      const todayOrders = await prisma.order.findMany({
        where: {
          orderStatus: 'CONFIRMED',
          createdAt: {
            gte: startUtc,
            lte: endUtc,
          },
        },
        include: {
          items: true,
        },
      });

      const totalOrders = todayOrders.length;
      const totalRevenueInPaise = todayOrders.reduce((sum, o) => sum + o.totalAmountInPaise, 0);
      const itemMap = new Map();

      for (const order of todayOrders) {
        for (const orderItem of order.items) {
          const prev = itemMap.get(orderItem.productId) || {
            productId: orderItem.productId,
            productName: orderItem.productNameSnapshot,
            quantitySold: 0,
            revenueInPaise: 0,
          };
          prev.quantitySold += orderItem.quantity;
          prev.revenueInPaise += orderItem.subtotalInPaise;
          itemMap.set(orderItem.productId, prev);
        }
      }

      const topProducts = Array.from(itemMap.values())
        .sort((a, b) => b.quantitySold - a.quantitySold || b.revenueInPaise - a.revenueInPaise)
        .slice(0, 5);

      const totalUnitsSold = Array.from(itemMap.values()).reduce(
        (sum, entry) => sum + entry.quantitySold,
        0,
      );

      const requestedItems = matchedItems.map((item) => {
        if (item.status !== 'MATCHED' || !item.product) {
          return {
            rawProductName: item.rawProductName,
            status: item.status,
            product: null,
            candidates: item.candidates || [],
            quantitySold: 0,
            revenueInPaise: 0,
          };
        }
        const agg = itemMap.get(item.product.id);
        return {
          rawProductName: item.rawProductName,
          status: 'MATCHED',
          product: item.product,
          candidates: [],
          quantitySold: agg ? agg.quantitySold : 0,
          revenueInPaise: agg ? agg.revenueInPaise : 0,
        };
      });

      let spokenResponseHi;
      if (requestedItems.length > 0 && requestedItems.every((r) => r.status === 'MATCHED')) {
        spokenResponseHi = requestedItems
          .map(
            (r) =>
              `आज ${r.product.name} के ${r.quantitySold} पीस बिके हैं (₹${formatRupeesText(r.revenueInPaise)})।`,
          )
          .join(' ');
      } else if (parsedCommand.queryType === 'TOP_SELLING') {
        spokenResponseHi =
          topProducts.length > 0
            ? `आज सबसे ज्यादा ${topProducts[0].productName} (${topProducts[0].quantitySold} पीस) बिका है।`
            : 'आज अभी तक कोई कन्फर्म ऑर्डर दर्ज नहीं हुआ है।';
      } else {
        spokenResponseHi =
          totalOrders > 0
            ? `आज कुल ${totalOrders} ऑर्डर और ₹${formatRupeesText(totalRevenueInPaise)} की बिक्री हुई है।`
            : 'आज अभी तक कोई कन्फर्म ऑर्डर दर्ज नहीं हुआ है।';
      }

      return {
        intent: 'GET_DAILY_SALES',
        requiresConfirmation: false,
        requiresClarification:
          matchedItems.length > 0 && requiresClarification,
        clarificationReason:
          matchedItems.length > 0 && requiresClarification
            ? 'Requested product could not be uniquely matched in the catalogue.'
            : null,
        queryType: parsedCommand.queryType || 'DAILY_SUMMARY',
        dailySalesSummary: {
          totalOrders,
          totalRevenueInPaise,
          totalUnitsSold,
          topProducts,
          requestedItems,
        },
        matchedItems,
        spokenResponseHi,
      };
    }

    case 'RECORD_PAYMENT': {
      const target = await resolveTargetCustomer({
        customerId: parsedCommand.customerId,
        customerName: parsedCommand.customerName,
      });

      if (target.status !== 'FOUND') {
        return {
          intent: 'RECORD_PAYMENT',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: target.message,
          customer: null,
          customerCandidates: target.candidates,
          amountInPaise: parsedCommand.amountInPaise,
          paymentMethod: parsedCommand.paymentMethod || 'CASH',
          currentBalance: null,
          projectedBalanceInPaise: null,
        };
      }

      const balance = await getCustomerBalance(target.customer.id);
      const amountInPaise = parsedCommand.amountInPaise;

      if (!amountInPaise || amountInPaise <= 0) {
        return {
          intent: 'RECORD_PAYMENT',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: 'Specify a valid payment amount in rupees.',
          customer: target.customer,
          customerCandidates: [],
          amountInPaise: null,
          paymentMethod: parsedCommand.paymentMethod || 'CASH',
          currentBalance: balance,
          projectedBalanceInPaise: null,
        };
      }

      if (balance.outstandingBalanceInPaise <= 0) {
        return {
          intent: 'RECORD_PAYMENT',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: `${target.customer.name} currently has ₹0 outstanding balance.`,
          customer: target.customer,
          customerCandidates: [],
          amountInPaise,
          paymentMethod: parsedCommand.paymentMethod || 'CASH',
          currentBalance: balance,
          projectedBalanceInPaise: 0,
        };
      }

      if (amountInPaise > balance.outstandingBalanceInPaise) {
        return {
          intent: 'RECORD_PAYMENT',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: `Amount ₹${(amountInPaise / 100).toFixed(2).replace(/\.00$/, '')} exceeds ${target.customer.name}'s outstanding balance of ₹${(balance.outstandingBalanceInPaise / 100).toFixed(2).replace(/\.00$/, '')}.`,
          customer: target.customer,
          customerCandidates: [],
          amountInPaise,
          paymentMethod: parsedCommand.paymentMethod || 'CASH',
          currentBalance: balance,
          projectedBalanceInPaise: null,
        };
      }

      return {
        intent: 'RECORD_PAYMENT',
        requiresConfirmation: true,
        requiresClarification: false,
        clarificationReason: null,
        customer: target.customer,
        customerCandidates: [],
        amountInPaise,
        paymentMethod: parsedCommand.paymentMethod || 'CASH',
        currentBalance: balance,
        projectedBalanceInPaise: balance.outstandingBalanceInPaise - amountInPaise,
      };
    }

    case 'CHECK_CUSTOMER_BALANCE': {
      const target = await resolveTargetCustomer({
        customerId: parsedCommand.customerId,
        customerName: parsedCommand.customerName,
      });

      if (target.status !== 'FOUND') {
        return {
          intent: 'CHECK_CUSTOMER_BALANCE',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: target.message,
          customer: null,
          customerCandidates: target.candidates,
          balance: null,
        };
      }

      const balance = await getCustomerBalance(target.customer.id);
      return {
        intent: 'CHECK_CUSTOMER_BALANCE',
        requiresConfirmation: false,
        requiresClarification: false,
        clarificationReason: null,
        customer: target.customer,
        customerCandidates: [],
        balance,
      };
    }

    case 'LIST_OUTSTANDING_CUSTOMERS': {
      const outstanding = await listOutstandingCustomers();
      return {
        intent: 'LIST_OUTSTANDING_CUSTOMERS',
        requiresConfirmation: false,
        requiresClarification: false,
        clarificationReason: null,
        outstanding,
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
