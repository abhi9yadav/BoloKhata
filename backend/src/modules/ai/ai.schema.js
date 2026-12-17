import { z } from 'zod';

export const SUPPORTED_INTENTS = [
  'CREATE_ORDER',
  'MODIFY_ORDER',
  'CANCEL_ORDER',
  'CREATE_PRODUCT',
  'RESTOCK_PRODUCT',
  'RESTOCK_MULTIPLE_PRODUCTS',
  'UPDATE_PRODUCT_PRICE',
  'ADJUST_STOCK',
  'REMOVE_DAMAGED_STOCK',
  'CHECK_STOCK',
  'CHECK_LOW_STOCK',
  'GET_DAILY_SALES',
  'RECORD_PAYMENT',
  'CHECK_CUSTOMER_BALANCE',
  'LIST_OUTSTANDING_CUSTOMERS',
  'UNKNOWN',
];

const itemQuantitySchema = z.preprocess(
  (value) => (value === null || value === undefined ? 1 : value),
  z
    .number({ error: 'Item quantity must be a positive integer' })
    .int('Item quantity must be an integer')
    .min(1, 'Item quantity must be at least 1')
    .max(10000, 'Item quantity cannot exceed 10000'),
);

export const parsedCommandItemSchema = z.object({
  productName: z.string().trim().min(1, 'Product name is required').max(120),
  quantity: itemQuantitySchema,
  unitType: z.enum(['UNIT', 'PACK']).optional(),
  packUnitLabel: z.string().trim().max(30).nullish().optional(),
  action: z.enum(['ADD', 'SET', 'REMOVE']).optional(),
});

export const aiParsedCommandSchema = z.object({
  intent: z.enum(SUPPORTED_INTENTS),
  customerId: z
    .number()
    .int()
    .min(1)
    .nullish()
    .transform((v) => v ?? null),
  customerName: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .nullish()
    .transform((v) => v || null),
  orderId: z
    .number()
    .int()
    .min(1)
    .nullish()
    .transform((v) => v ?? null),
  productName: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .nullish()
    .transform((v) => v || null),
  category: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .nullish()
    .transform((v) => v || null),
  unit: z
    .string()
    .trim()
    .min(1)
    .max(30)
    .nullish()
    .transform((v) => v || null),
  trackInventory: z
    .boolean()
    .nullish()
    .transform((v) => (v === undefined ? null : v)),
  initialStock: z
    .number()
    .int()
    .min(0)
    .max(100000)
    .nullish()
    .transform((v) => v ?? null),
  priceInPaise: z
    .number()
    .int()
    .min(0)
    .max(10_000_000)
    .nullish()
    .transform((v) => v ?? null),
  suggestedAliases: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .nullish()
    .transform((v) => v ?? []),
  queryType: z
    .enum(['ITEM_SALES', 'TOP_SELLING', 'DAILY_SUMMARY'])
    .nullish()
    .transform((v) => v ?? null),
  amountInPaise: z
    .number()
    .int()
    .min(1)
    .max(10_000_000)
    .nullish()
    .transform((v) => v ?? null),
  paymentMethod: z
    .enum(['CASH', 'UPI', 'CARD', 'OTHER'])
    .nullish()
    .transform((v) => v ?? null),
  paymentStatus: z
    .enum(['PAID', 'UNPAID'])
    .nullish()
    .transform((v) => v ?? null),
  items: z.array(parsedCommandItemSchema).max(50).default([]),
  clarificationNeeded: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => v || null),
  reason: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
});

export const parseTranscriptBodySchema = z.object({
  transcript: z
    .string()
    .trim()
    .min(1, 'Transcript text is required')
    .max(1000, 'Transcript is too long'),
  mode: z.enum(['auto', 'ai', 'offline']).default('auto'),
});

export const executePreviewBodySchema = z
  .object({
    transcript: z.string().trim().min(1).max(1000).optional(),
    parsedCommand: aiParsedCommandSchema.optional(),
    mode: z.enum(['auto', 'ai', 'offline']).default('auto'),
  })
  .refine((data) => Boolean(data.transcript || data.parsedCommand), {
    message: 'Either transcript or parsedCommand is required',
  });
