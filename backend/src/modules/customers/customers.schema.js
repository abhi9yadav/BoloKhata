import { z } from 'zod';

export const PAYMENT_METHODS = ['CASH', 'UPI', 'CARD', 'OTHER'];

const strictPositiveInt = (fieldName) =>
  z
    .number({
      error: `${fieldName} must be a positive integer`,
    })
    .int(`${fieldName} must be an integer`)
    .min(1, `${fieldName} must be at least 1`);

export const customerIdParamsSchema = z.object({
  id: z.coerce.number().int('Customer id must be an integer').min(1, 'Customer id must be positive'),
});

export const listCustomersQuerySchema = z.object({
  search: z.string().trim().optional(),
  withBalanceOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const createCustomerBodySchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(100, 'Customer name is too long'),
  phone: z.string().trim().max(20, 'Phone is too long').optional(),
  identifier: z.string().trim().max(80, 'Identifier is too long').optional(),
});

export const createPaymentBodySchema = z.object({
  amountInPaise: strictPositiveInt('amountInPaise').max(10_000_000, 'Amount is too large'),
  paymentMethod: z.enum(PAYMENT_METHODS).default('CASH'),
  idempotencyKey: z
    .string()
    .trim()
    .min(1, 'idempotencyKey cannot be empty')
    .max(128, 'idempotencyKey is too long')
    .optional(),
  notes: z.string().trim().max(250, 'Notes are too long').optional(),
});
