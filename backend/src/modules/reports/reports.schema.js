import { z } from 'zod';

const dateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

export const reportsFilterQuerySchema = z
  .object({
    startDate: dateOnlySchema.optional(),
    endDate: dateOnlySchema.optional(),
    source: z.enum(['all', 'live', 'historical']).default('all'),
  })
  .refine(
    (data) => !data.startDate || !data.endDate || data.startDate <= data.endDate,
    { message: 'startDate cannot be after endDate' },
  );

export const importCsvBodySchema = z.object({
  csvText: z.string().min(1, 'csvText is required').max(2 * 1024 * 1024, 'CSV payload too large'),
  sourceName: z.string().trim().min(1).max(120).default('uploaded.csv'),
});
