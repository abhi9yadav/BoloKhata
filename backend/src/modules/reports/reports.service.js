import { prisma } from '../../config/database.js';
import { parseCommandOffline } from '../ai/aiParser.service.js';
import { matchCommandItems } from '../ai/productMatcher.service.js';
import { listOutstandingCustomers } from '../customers/customers.service.js';
import { listLowStockProducts } from '../inventory/inventory.service.js';
import { listProducts } from '../products/products.service.js';

const IST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const IST_HOUR_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  hour12: false,
});

function toIstDateKey(dateValue) {
  return IST_DATE_FORMATTER.format(new Date(dateValue));
}

function toIstHour(dateValue) {
  const hourStr = IST_HOUR_FORMATTER.format(new Date(dateValue));
  return Number(hourStr) % 24;
}

function buildDateRangeFilter(startDate, endDate, fieldName) {
  if (!startDate && !endDate) return {};
  const range = {};
  if (startDate) {
    range.gte = new Date(`${startDate}T00:00:00+05:30`);
  }
  if (endDate) {
    range.lte = new Date(`${endDate}T23:59:59.999+05:30`);
  }
  return { [fieldName]: range };
}

function formatHourLabel(hour) {
  const start = String(hour).padStart(2, '0');
  const end = String((hour + 1) % 24).padStart(2, '0');
  return `${start}:00–${end}:00`;
}

export async function getReportsSummary({ startDate, endDate, source = 'all' } = {}) {
  const includeLive = source === 'all' || source === 'live';
  const includeHistorical = source === 'all' || source === 'historical';

  const [liveOrders, historicalOrders, outstandingPayments, lowStockProducts] = await Promise.all([
    includeLive
      ? prisma.order.findMany({
          where: {
            orderStatus: 'CONFIRMED',
            ...buildDateRangeFilter(startDate, endDate, 'createdAt'),
          },
          include: { items: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
      : Promise.resolve([]),
    includeHistorical
      ? prisma.historicalOrder.findMany({
          where: buildDateRangeFilter(startDate, endDate, 'orderTimestamp'),
          include: { items: true },
          orderBy: [{ orderTimestamp: 'asc' }, { id: 'asc' }],
        })
      : Promise.resolve([]),
    listOutstandingCustomers(),
    listLowStockProducts(),
  ]);

  const normalizedOrders = [
    ...liveOrders.map((order) => ({
      source: 'live',
      orderKey: `LIVE-${order.id}`,
      timestamp: order.createdAt,
      customer: order.customerDisplayName,
      totalInPaise: order.totalAmountInPaise,
      items: order.items.map((item) => ({
        itemName: item.productNameSnapshot,
        quantity: item.quantity,
        subtotalInPaise: item.subtotalInPaise,
      })),
    })),
    ...historicalOrders.map((order) => ({
      source: 'historical',
      orderKey: order.externalOrderId,
      timestamp: order.orderTimestamp,
      customer: order.customerAlias,
      totalInPaise: order.computedTotalInPaise,
      items: order.items.map((item) => ({
        itemName: item.itemName,
        quantity: item.quantity,
        subtotalInPaise: item.subtotalInPaise,
      })),
    })),
  ];

  const dailyMap = new Map();
  const itemMap = new Map();
  const hourMap = new Map();

  let totalSalesInPaise = 0;
  let totalQuantitySold = 0;

  for (const order of normalizedOrders) {
    totalSalesInPaise += order.totalInPaise;

    const dateKey = toIstDateKey(order.timestamp);
    const dayEntry = dailyMap.get(dateKey) || {
      date: dateKey,
      salesInPaise: 0,
      orderCount: 0,
    };
    dayEntry.salesInPaise += order.totalInPaise;
    dayEntry.orderCount += 1;
    dailyMap.set(dateKey, dayEntry);

    const hour = toIstHour(order.timestamp);
    const hourEntry = hourMap.get(hour) || {
      hour,
      label: formatHourLabel(hour),
      orderCount: 0,
      salesInPaise: 0,
    };
    hourEntry.orderCount += 1;
    hourEntry.salesInPaise += order.totalInPaise;
    hourMap.set(hour, hourEntry);

    const seenItemsInOrder = new Set();
    for (const item of order.items) {
      totalQuantitySold += item.quantity;
      const key = item.itemName.trim().toLocaleLowerCase();
      const existingItem = itemMap.get(key) || {
        itemName: item.itemName.trim(),
        quantitySold: 0,
        revenueInPaise: 0,
        orderCount: 0,
      };
      existingItem.quantitySold += item.quantity;
      existingItem.revenueInPaise += item.subtotalInPaise;
      if (!seenItemsInOrder.has(key)) {
        existingItem.orderCount += 1;
        seenItemsInOrder.add(key);
      }
      itemMap.set(key, existingItem);
    }
  }

  const dailySales = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  const itemSales = Array.from(itemMap.values()).sort(
    (a, b) =>
      b.quantitySold - a.quantitySold ||
      b.revenueInPaise - a.revenueInPaise ||
      a.itemName.localeCompare(b.itemName),
  );
  const peakOrderingHours = Array.from(hourMap.values()).sort((a, b) => a.hour - b.hour);

  const peakHour =
    peakOrderingHours.length > 0
      ? [...peakOrderingHours].sort(
          (a, b) => b.orderCount - a.orderCount || b.salesInPaise - a.salesInPaise,
        )[0]
      : null;

  return {
    filters: {
      startDate: startDate || null,
      endDate: endDate || null,
      source,
    },
    totals: {
      totalSalesInPaise,
      totalOrders: normalizedOrders.length,
      totalQuantitySold,
      liveOrdersCount: liveOrders.length,
      historicalOrdersCount: historicalOrders.length,
    },
    dailySales,
    itemSales,
    bestSellingProducts: itemSales.slice(0, 5),
    peakOrderingHours,
    peakHour,
    outstandingPayments,
    lowStockProducts: {
      count: lowStockProducts.length,
      items: lowStockProducts,
    },
  };
}

export async function getEvaluationMetrics() {
  const historicalCount = await prisma.historicalOrder.count();

  return {
    historicalOrdersAvailable: historicalCount,
    timingsMeasured: false,
    manualEntryTimeMeanSeconds: null,
    manualEntryTimeMedianSeconds: null,
    voiceEntryTimeMeanSeconds: null,
    voiceEntryTimeMedianSeconds: null,
    timeReductionPercent: null,
    correctionRate: null,
    orderExtractionAccuracy: null,
    labels: {
      manualEntryTimeMeanSeconds: 'Not measured',
      manualEntryTimeMedianSeconds: 'Not measured',
      voiceEntryTimeMeanSeconds: 'Not measured',
      voiceEntryTimeMedianSeconds: 'Not measured',
      timeReductionPercent: 'Not measured',
      correctionRate: 'Not measured',
      orderExtractionAccuracy: 'Not measured',
    },
    note: 'Manual and voice entry timing durations were not recorded in fieldwork data.csv, so timing comparisons are honestly reported as "Not measured". You can replay imported orders through the validation & parsing pipeline below without affecting live stock.',
  };
}

/**
 * Replays imported historical orders through the deterministic parser and catalogue matcher
 * without modifying live inventory, live orders, or stock movements.
 */
export async function replayHistoricalOrders() {
  const [historicalOrders, { products: activeCatalogue }] = await Promise.all([
    prisma.historicalOrder.findMany({
      include: { items: true },
      orderBy: [{ orderTimestamp: 'asc' }, { id: 'asc' }],
    }),
    listProducts(),
  ]);

  if (historicalOrders.length === 0) {
    return {
      replayedOrderCount: 0,
      parseValidOrders: 0,
      totalItemsReplayed: 0,
      matchedItemsCount: 0,
      ambiguousItemsCount: 0,
      unmatchedItemsCount: 0,
      catalogueMatchRatePercent: null,
      sampleFailures: [],
      note: 'No historical orders imported yet. Import data.csv first to run pipeline replay.',
    };
  }

  let parseValidOrders = 0;
  let totalItemsReplayed = 0;
  let matchedItemsCount = 0;
  let ambiguousItemsCount = 0;
  let unmatchedItemsCount = 0;
  const sampleFailures = [];

  for (const order of historicalOrders) {
    const syntheticTranscript = `${order.customerAlias} ke liye ${order.items
      .map((item) => `${item.quantity} ${item.itemName}`)
      .join(' aur ')}`;

    const parsed = parseCommandOffline(syntheticTranscript);
    const parsedValid =
      parsed.intent === 'CREATE_ORDER' && parsed.items.length === order.items.length;

    if (parsedValid) {
      parseValidOrders += 1;
    }

    const matched = matchCommandItems(parsed.items, activeCatalogue);
    for (const m of matched) {
      totalItemsReplayed += 1;
      if (m.status === 'MATCHED') matchedItemsCount += 1;
      else if (m.status === 'AMBIGUOUS') ambiguousItemsCount += 1;
      else {
        unmatchedItemsCount += 1;
        if (sampleFailures.length < 10) {
          sampleFailures.push({
            orderId: order.externalOrderId,
            itemName: m.rawProductName,
            status: m.status,
          });
        }
      }
    }
  }

  const catalogueMatchRatePercent =
    totalItemsReplayed > 0
      ? Number(((matchedItemsCount / totalItemsReplayed) * 100).toFixed(1))
      : null;

  return {
    replayedOrderCount: historicalOrders.length,
    parseValidOrders,
    parseValidationPassRatePercent: Number(
      ((parseValidOrders / historicalOrders.length) * 100).toFixed(1),
    ),
    totalItemsReplayed,
    matchedItemsCount,
    ambiguousItemsCount,
    unmatchedItemsCount,
    catalogueMatchRatePercent,
    sampleFailures,
  };
}

function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str) && !/^-?\d+(\.\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportReportsCsv(filters = {}) {
  const summary = await getReportsSummary(filters);
  const lines = [];

  lines.push('section,key,quantity_or_orders,amount_inr');
  lines.push(
    [
      'SUMMARY',
      'Total Sales',
      summary.totals.totalOrders,
      (summary.totals.totalSalesInPaise / 100).toFixed(2),
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  lines.push(
    ['SUMMARY', 'Total Quantity Sold', summary.totals.totalQuantitySold, '0.00']
      .map(escapeCsvCell)
      .join(','),
  );

  for (const day of summary.dailySales) {
    lines.push(
      ['DAILY_SALES', day.date, day.orderCount, (day.salesInPaise / 100).toFixed(2)]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  for (const item of summary.itemSales) {
    lines.push(
      ['ITEM_SALES', item.itemName, item.quantitySold, (item.revenueInPaise / 100).toFixed(2)]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  for (const hr of summary.peakOrderingHours) {
    lines.push(
      ['PEAK_HOUR', hr.label, hr.orderCount, (hr.salesInPaise / 100).toFixed(2)]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  return `${lines.join('\r\n')}\r\n`;
}
