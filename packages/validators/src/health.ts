import type { HealthResponse } from "@rowscope/shared-types";
import { z } from "zod";

/**
 * Runtime contract for the health endpoint. Keeping this schema next to the
 * shared TypeScript type lets tests and future consumers verify responses at
 * the boundary instead of trusting a cast.
 */
export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string().min(1),
  version: z.string().min(1),
  timestamp: z.iso.datetime(),
  uptimeSeconds: z.number().nonnegative(),
}) satisfies z.ZodType<HealthResponse>;
