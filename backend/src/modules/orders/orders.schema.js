import { z } from 'zod';

const strictPositiveInt = (fieldName) =>
  z
    .number({
      error: `${fieldName} must be a positive integer`,
    })
    .int(`${fieldName} must be an integer`)
    .min(1, `${fieldName} must be at least 1`);

export const orderIdParamsSchema = z.object({
  id: z.coerce.number().int('Order id must be an integer').min(1, 'Order id must be positive'),
});

export const orderItemInputSchema = z.object({
  productId: strictPositiveInt('productId'),
  quantity: strictPositiveInt('quantity'),
});

export const previewOrderBodySchema = z.object({
  items: z.array(orderItemInputSchema).min(1, 'At least one order item is required').max(100),
});

export const createOrderBodySchema = z.object({
  customerId: strictPositiveInt('customerId').optional(),
  customerName: z.string().trim().max(100, 'Customer name is too long').optional(),
  paymentStatus: z.enum(['PAID', 'UNPAID']).default('UNPAID'),
  idempotencyKey: z
    .string()
    .trim()
    .min(1, 'idempotencyKey cannot be empty')
    .max(128, 'idempotencyKey is too long')
    .optional(),
  items: z.array(orderItemInputSchema).min(1, 'At least one order item is required').max(100),
});

export const updateOrderBodySchema = z
  .object({
    customerId: strictPositiveInt('customerId').nullable().optional(),
    customerName: z.string().trim().max(100, 'Customer name is too long').optional(),
    paymentStatus: z.enum(['PAID', 'UNPAID']).optional(),
    items: z
      .array(orderItemInputSchema)
      .min(1, 'Order must contain at least one item')
      .max(100)
      .optional(),
  })
  .refine(
    (data) =>
      data.customerId !== undefined ||
      data.customerName !== undefined ||
      data.paymentStatus !== undefined ||
      data.items !== undefined,
    { message: 'At least one field must be provided to update the order' },
  );

export const listOrdersQuerySchema = z.object({
  orderStatus: z.enum(['CONFIRMED', 'CANCELLED']).optional(),
  paymentStatus: z.enum(['PAID', 'UNPAID']).optional(),
  search: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
