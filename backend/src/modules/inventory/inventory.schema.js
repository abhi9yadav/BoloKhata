import { z } from 'zod';

const strictPositiveInt = (fieldName) =>
  z
    .number({ error: `${fieldName} must be a positive integer` })
    .int(`${fieldName} must be an integer`)
    .min(1, `${fieldName} must be at least 1`);

const strictNonNegativeInt = (fieldName) =>
  z
    .number({ error: `${fieldName} must be a non-negative integer` })
    .int(`${fieldName} must be an integer`)
    .min(0, `${fieldName} cannot be negative`);

export const listMovementsQuerySchema = z.object({
  productId: z.coerce.number().int().min(1).optional(),
  movementType: z
    .enum([
      'INITIAL_STOCK',
      'RESTOCK',
      'SALE',
      'ADJUSTMENT',
      'DAMAGED',
      'ORDER_EDIT',
      'ORDER_CANCEL',
    ])
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const listPriceHistoryQuerySchema = z.object({
  productId: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const bulkRestockBodySchema = z.object({
  idempotencyKey: z
    .string()
    .trim()
    .min(1, 'idempotencyKey is required')
    .max(128, 'idempotencyKey is too long')
    .optional(),
  items: z
    .array(
      z.object({
        productId: strictPositiveInt('productId'),
        quantity: strictPositiveInt('quantity').max(10000),
        reason: z.string().trim().max(200).optional(),
      }),
    )
    .min(1, 'At least one product is required for bulk restock')
    .max(50),
});

export const adjustStockBodySchema = z
  .object({
    productId: strictPositiveInt('productId'),
    mode: z.enum(['SET_ABSOLUTE', 'REMOVE_DAMAGED']),
    quantity: strictNonNegativeInt('quantity').max(100000),
    reason: z.string().trim().max(200).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .refine((data) => data.mode !== 'REMOVE_DAMAGED' || data.quantity >= 1, {
    message: 'Damaged quantity to deduct must be at least 1',
    path: ['quantity'],
  });
