import type {
  ConnectionStatusResponse,
  ConnectionSummary,
  ConnectionTestResult,
} from "@rowscope/shared-types";
import { CONNECTION_SSL_MODES, CONNECTION_STATUSES } from "@rowscope/shared-types";
import { z } from "zod";

const connectionNameSchema = z
  .string()
  .trim()
  .min(1, "Connection name is required.")
  .max(80, "Connection name must be 80 characters or fewer.");

const hostSchema = z
  .string()
  .trim()
  .min(1, "Host is required.")
  .max(255, "Host must be 255 characters or fewer.")
  .refine((value) => !/\s/.test(value), "Host must not contain whitespace.");

const portSchema = z.coerce
  .number()
  .int("Port must be a whole number.")
  .min(1, "Port must be between 1 and 65535.")
  .max(65_535, "Port must be between 1 and 65535.")
  .default(5432);

const databaseSchema = z
  .string()
  .trim()
  .min(1, "Database name is required.")
  .max(255, "Database name must be 255 characters or fewer.");

const usernameSchema = z
  .string()
  .trim()
  .min(1, "Username is required.")
  .max(255, "Username must be 255 characters or fewer.");

/**
 * Passwords are deliberately not trimmed or normalized. An empty string is
 * rejected: updates signal "preserve the existing password" by omitting the
 * field, never by sending an empty value.
 */
const passwordSchema = z
  .string()
  .min(1, "Password must not be empty.")
  .max(4096, "Password is too long.");

export const connectionSslModeSchema = z.enum(CONNECTION_SSL_MODES);

export const connectionStatusSchema = z.enum(CONNECTION_STATUSES);

export const connectionIdSchema = z.uuid("Invalid connection ID.");

export const connectionUriSchema = z
  .string()
  .trim()
  .min(1, "Connection URI is required.")
  .max(8192, "Connection URI is too long.")
  .regex(/^postgres(ql)?:\/\//i, "Use a postgres:// or postgresql:// connection URI.");

const fieldsConfigSchema = z.strictObject({
  method: z.literal("fields"),
  host: hostSchema,
  port: portSchema,
  database: databaseSchema,
  username: usernameSchema,
  password: passwordSchema.optional(),
  sslMode: connectionSslModeSchema.default("disable"),
});

const uriConfigSchema = z.strictObject({
  method: z.literal("uri"),
  uri: connectionUriSchema,
});

export const createConnectionSchema = z.discriminatedUnion("method", [
  fieldsConfigSchema.extend({ name: connectionNameSchema }),
  uriConfigSchema.extend({ name: connectionNameSchema }),
]);

export const updateConnectionSchema = createConnectionSchema;

export const testConnectionSchema = z.discriminatedUnion("method", [
  fieldsConfigSchema,
  uriConfigSchema,
]);

export const connectionSummarySchema = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65_535),
  database: z.string().min(1),
  username: z.string().min(1),
  sslMode: connectionSslModeSchema,
  hasPassword: z.boolean(),
  status: connectionStatusSchema,
  lastError: z.string().min(1).optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
}) satisfies z.ZodType<ConnectionSummary>;

export const connectionListSchema = z.array(connectionSummarySchema);

export const connectionTestResultSchema = z.strictObject({
  success: z.boolean(),
  message: z.string().min(1),
  latencyMs: z.number().nonnegative(),
  serverVersion: z.string().min(1).optional(),
}) satisfies z.ZodType<ConnectionTestResult>;

export const connectionStatusResponseSchema = z.strictObject({
  id: z.uuid(),
  status: connectionStatusSchema,
  lastError: z.string().min(1).optional(),
}) satisfies z.ZodType<ConnectionStatusResponse>;

export type ConnectionWriteInput = z.infer<typeof createConnectionSchema>;
export type ConnectionUpdateInput = z.infer<typeof updateConnectionSchema>;
export type ConnectionTestInput = z.infer<typeof testConnectionSchema>;
export type ConnectionSslModeValue = z.infer<typeof connectionSslModeSchema>;
export type ConnectionStatusValue = z.infer<typeof connectionStatusSchema>;

