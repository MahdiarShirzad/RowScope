import { z } from "zod";

/**
 * Environment variables are parsed once at startup. Invalid values fail fast
 * instead of surfacing as confusing runtime errors later.
 */
const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  CORS_ORIGINS: z.string().min(1).default("http://localhost:3000,http://127.0.0.1:3000"),
  /** Directory for local, non-sensitive metadata (SQLite database, WAL files). */
  ROWSCOPE_DATA_DIR: z.string().min(1).default(".data"),
});

export type Environment = z.infer<typeof environmentSchema>;

export function validateEnvironment(config: Record<string, unknown>): Environment {
  const result = environmentSchema.safeParse(config);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`)
      .join("; ");

    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return result.data;
}
