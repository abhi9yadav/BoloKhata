import { z } from 'zod';

export const listMovementsQuerySchema = z.object({
  productId: z.coerce.number().int().min(1).optional(),
  movementType: z
    .enum(['INITIAL_STOCK', 'RESTOCK', 'SALE', 'ADJUSTMENT', 'ORDER_EDIT', 'ORDER_CANCEL'])
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
