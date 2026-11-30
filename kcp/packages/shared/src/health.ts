import { z } from 'zod';

/** Contract of GET /api/v1/health, shared by the API and the web app. */
export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  time: z.string().datetime(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
