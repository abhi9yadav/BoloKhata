import { z } from 'zod';

const strictNonNegativeInt = (fieldName) =>
  z
    .number({
      error: `${fieldName} must be an integer`,
    })
    .int(`${fieldName} must be an integer`)
    .min(0, `${fieldName} cannot be negative`);

const strictPositiveInt = (fieldName) =>
  z
    .number({
      error: `${fieldName} must be a positive integer`,
    })
    .int(`${fieldName} must be an integer`)
    .min(1, `${fieldName} must be at least 1`);

const aliasesSchema = z
  .array(z.string().trim().min(1, 'Alias cannot be empty').max(80, 'Alias is too long'))
  .max(25, 'Too many aliases')
  .transform((items) => {
    const seen = new Set();
    const deduped = [];
    for (const item of items) {
      const key = item.toLocaleLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(item);
      }
    }
    return deduped;
  });

const optionalBooleanQuery = z
  .enum(['true', 'false'])
  .transform((val) => val === 'true')
  .optional();

export const productIdParamsSchema = z.object({
  id: z.coerce.number().int('Product id must be an integer').min(1, 'Product id must be positive'),
});

export const listProductsQuerySchema = z.object({
  search: z.string().trim().optional(),
  category: z.string().trim().optional(),
  trackInventory: optionalBooleanQuery,
  includeInactive: optionalBooleanQuery,
  lowStockOnly: optionalBooleanQuery,
});

export const createProductBodySchema = z.object({
  name: z.string().trim().min(1, 'Product name is required').max(120, 'Product name is too long'),
  category: z.string().trim().min(1, 'Category is required').max(60, 'Category is too long'),
  aliases: aliasesSchema.default([]),
  priceInPaise: strictNonNegativeInt('priceInPaise'),
  stockQuantity: strictNonNegativeInt('stockQuantity').default(0),
  lowStockThreshold: strictNonNegativeInt('lowStockThreshold').default(5),
  trackInventory: z.boolean().default(true),
  unit: z.string().trim().min(1).max(30).default('piece'),
  unitsPerPack: strictPositiveInt('unitsPerPack').nullable().optional(),
  initialStockReason: z.string().trim().max(200).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const updateProductBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Product name cannot be empty').max(120).optional(),
    category: z.string().trim().min(1, 'Category cannot be empty').max(60).optional(),
    aliases: aliasesSchema.optional(),
    priceInPaise: strictNonNegativeInt('priceInPaise').optional(),
    stockQuantity: strictNonNegativeInt('stockQuantity').optional(),
    lowStockThreshold: strictNonNegativeInt('lowStockThreshold').optional(),
    trackInventory: z.boolean().optional(),
    unit: z.string().trim().min(1).max(30).optional(),
    unitsPerPack: strictPositiveInt('unitsPerPack').nullable().optional(),
    adjustmentReason: z.string().trim().max(200).optional(),
    priceChangeReason: z.string().trim().max(200).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.category !== undefined ||
      data.aliases !== undefined ||
      data.priceInPaise !== undefined ||
      data.stockQuantity !== undefined ||
      data.lowStockThreshold !== undefined ||
      data.trackInventory !== undefined ||
      data.unit !== undefined ||
      data.unitsPerPack !== undefined,
    { message: 'At least one field must be provided for update' },
  );

export const restockProductBodySchema = z.object({
  quantity: strictPositiveInt('quantity'),
  reason: z.string().trim().min(1, 'Reason cannot be empty').max(200).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});
