import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '../../config/database.js';
import { AppError } from '../../middleware/errorHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../../..');

export const FIELDWORK_CSV_SCHEMA = Object.freeze({
  requiredColumns: [
    'order_id',
    'timestamp',
    'customer_alias',
    'item_name',
    'quantity',
    'unit_price_inr',
    'order_total_inr',
  ],
  timestampFormat: 'YYYY-MM-DD HH:mm:ss IST (or ISO-8601)',
  currencyUnit: 'INR (converted to integer paise)',
});

export function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function parseFieldworkTimestamp(rawValue) {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return null;

  const istMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s+IST$/i);
  if (istMatch) {
    const parsed = new Date(`${istMatch[1]}T${istMatch[2]}+05:30`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseNonNegativeRupeesToPaise(rawValue) {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed || !/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const paise = Math.round(Number(trimmed) * 100);
  return Number.isSafeInteger(paise) && paise >= 0 ? paise : null;
}

export function validateAndGroupFieldworkCsv(csvText) {
  const normalizedText = String(csvText || '').replace(/^\uFEFF/, '');
  const rawLines = normalizedText.split(/\r?\n/);

  const nonEmptyLines = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    if (rawLines[i].trim() !== '') {
      nonEmptyLines.push({ rowNumber: i + 1, text: rawLines[i] });
    }
  }

  if (nonEmptyLines.length === 0) {
    throw new AppError('CSV content is empty', 400, 'EMPTY_CSV');
  }

  const headerFields = parseCsvLine(nonEmptyLines[0].text).map((h) => h.toLowerCase());
  const missingColumns = FIELDWORK_CSV_SCHEMA.requiredColumns.filter(
    (col) => !headerFields.includes(col),
  );
  if (missingColumns.length > 0) {
    throw new AppError(
      `CSV missing required columns: ${missingColumns.join(', ')}`,
      400,
      'INVALID_CSV_HEADER',
      { missingColumns, expectedColumns: FIELDWORK_CSV_SCHEMA.requiredColumns },
    );
  }

  const colIndex = Object.fromEntries(headerFields.map((col, idx) => [col, idx]));
  const dataLines = nonEmptyLines.slice(1);

  const rowErrors = [];
  const validRowsList = [];
  const orderGroups = new Map();

  for (const { rowNumber, text } of dataLines) {
    const fields = parseCsvLine(text);
    if (fields.length !== headerFields.length) {
      rowErrors.push({
        rowNumber,
        orderId: fields[colIndex.order_id] || null,
        errors: [`Expected ${headerFields.length} columns, found ${fields.length}`],
      });
      continue;
    }

    const orderId = fields[colIndex.order_id]?.trim();
    const rawTimestamp = fields[colIndex.timestamp]?.trim();
    const rawCustomer = fields[colIndex.customer_alias]?.trim();
    const itemName = fields[colIndex.item_name]?.trim();
    const rawQuantity = fields[colIndex.quantity]?.trim();
    const rawUnitPrice = fields[colIndex.unit_price_inr]?.trim();
    const rawOrderTotal = fields[colIndex.order_total_inr]?.trim();

    const errors = [];
    if (!orderId) errors.push('Missing order_id');

    const timestamp = parseFieldworkTimestamp(rawTimestamp);
    if (!timestamp) errors.push(`Invalid or missing timestamp "${rawTimestamp || ''}"`);

    if (!itemName) errors.push('Missing item_name');

    let quantity = null;
    if (!rawQuantity || !/^\d+$/.test(rawQuantity) || Number(rawQuantity) < 1) {
      errors.push(`Invalid quantity "${rawQuantity || ''}" (must be a positive integer)`);
    } else {
      quantity = Number(rawQuantity);
    }

    const unitPriceInPaise = parseNonNegativeRupeesToPaise(rawUnitPrice);
    if (unitPriceInPaise === null) {
      errors.push(`Invalid unit_price_inr "${rawUnitPrice || ''}"`);
    }

    let reportedOrderTotalInPaise = null;
    if (rawOrderTotal !== undefined && rawOrderTotal !== '') {
      reportedOrderTotalInPaise = parseNonNegativeRupeesToPaise(rawOrderTotal);
      if (reportedOrderTotalInPaise === null) {
        errors.push(`Invalid order_total_inr "${rawOrderTotal}"`);
      }
    }

    if (errors.length > 0) {
      rowErrors.push({
        rowNumber,
        orderId: orderId || null,
        errors,
      });
      if (orderId && !orderGroups.has(orderId)) {
        orderGroups.set(orderId, { hasInvalidRows: true, rows: [] });
      } else if (orderId) {
        orderGroups.get(orderId).hasInvalidRows = true;
      }
      continue;
    }

    const rowRecord = {
      rowNumber,
      orderId,
      timestamp,
      customerAlias: rawCustomer || 'Anonymous',
      itemName,
      quantity,
      unitPriceInPaise,
      subtotalInPaise: quantity * unitPriceInPaise,
      reportedOrderTotalInPaise,
    };

    validRowsList.push(rowRecord);
    if (!orderGroups.has(orderId)) {
      orderGroups.set(orderId, { hasInvalidRows: false, rows: [] });
    }
    orderGroups.get(orderId).rows.push(rowRecord);
  }

  const validOrders = [];
  for (const [externalOrderId, group] of orderGroups.entries()) {
    if (group.hasInvalidRows || group.rows.length === 0) {
      continue;
    }

    const computedTotalInPaise = group.rows.reduce((sum, r) => sum + r.subtotalInPaise, 0);
    const reportedValues = group.rows
      .map((r) => r.reportedOrderTotalInPaise)
      .filter((v) => v !== null);

    if (reportedValues.length > 0 && reportedValues[0] !== computedTotalInPaise) {
      rowErrors.push({
        rowNumber: group.rows[0].rowNumber,
        orderId: externalOrderId,
        errors: [
          `Order total mismatch: reported ${reportedValues[0]} paise vs computed ${computedTotalInPaise} paise`,
        ],
      });
      continue;
    }

    validOrders.push({
      externalOrderId,
      orderTimestamp: group.rows[0].timestamp,
      customerAlias: group.rows[0].customerAlias,
      computedTotalInPaise,
      reportedTotalInPaise: reportedValues.length > 0 ? reportedValues[0] : null,
      items: group.rows.map((r) => ({
        rowNumber: r.rowNumber,
        itemName: r.itemName,
        quantity: r.quantity,
        unitPriceInPaise: r.unitPriceInPaise,
        subtotalInPaise: r.subtotalInPaise,
      })),
    });
  }

  return {
    totalRows: dataLines.length,
    validRowCount: validRowsList.length,
    invalidRowCount: dataLines.length - validRowsList.length,
    validOrders,
    rowErrors,
  };
}

export async function importFieldworkCsv({ csvText, sourceName = 'data.csv' }) {
  const normalizedHashInput = String(csvText || '').replace(/\r\n/g, '\n').trim();
  const fileHash = crypto.createHash('sha256').update(normalizedHashInput).digest('hex');

  const existingBatch = await prisma.fieldworkImportBatch.findUnique({
    where: { fileHash },
  });

  if (existingBatch) {
    return {
      alreadyImported: true,
      batch: existingBatch,
      validRows: existingBatch.validRows,
      invalidRows: existingBatch.invalidRows,
      importedOrders: 0,
      skippedDuplicates: existingBatch.importedOrders,
      errors: [],
    };
  }

  const parsed = validateAndGroupFieldworkCsv(csvText);

  const result = await prisma.$transaction(async (tx) => {
    const existingOrderIds = new Set(
      (
        await tx.historicalOrder.findMany({
          where: {
            externalOrderId: {
              in: parsed.validOrders.map((o) => o.externalOrderId),
            },
          },
          select: { externalOrderId: true },
        })
      ).map((o) => o.externalOrderId),
    );

    const newOrders = parsed.validOrders.filter(
      (order) => !existingOrderIds.has(order.externalOrderId),
    );
    const skippedDuplicates = parsed.validOrders.length - newOrders.length;

    const batch = await tx.fieldworkImportBatch.create({
      data: {
        sourceName,
        fileHash,
        totalRows: parsed.totalRows,
        validRows: parsed.validRowCount,
        invalidRows: parsed.invalidRowCount,
        importedOrders: newOrders.length,
        skippedDuplicates,
      },
    });

    for (const order of newOrders) {
      await tx.historicalOrder.create({
        data: {
          batchId: batch.id,
          externalOrderId: order.externalOrderId,
          orderTimestamp: order.orderTimestamp,
          customerAlias: order.customerAlias,
          computedTotalInPaise: order.computedTotalInPaise,
          reportedTotalInPaise: order.reportedTotalInPaise,
          items: {
            create: order.items,
          },
        },
      });
    }

    return {
      alreadyImported: false,
      batch,
      validRows: parsed.validRowCount,
      invalidRows: parsed.invalidRowCount,
      importedOrders: newOrders.length,
      skippedDuplicates,
      errors: parsed.rowErrors,
    };
  });

  return result;
}

export async function importWorkspaceDataCsv() {
  const dataCsvPath = path.join(REPO_ROOT, 'data.csv');
  let csvText;
  try {
    csvText = await fs.readFile(dataCsvPath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new AppError(
        'data.csv was not found in the repository root. Upload a CSV file or place data.csv at the project root.',
        404,
        'DATA_CSV_NOT_FOUND',
        { expectedSchema: FIELDWORK_CSV_SCHEMA },
      );
    }
    throw error;
  }

  return importFieldworkCsv({ csvText, sourceName: 'data.csv' });
}

export async function listImportBatches() {
  return prisma.fieldworkImportBatch.findMany({
    orderBy: [{ importedAt: 'desc' }, { id: 'desc' }],
  });
}
