import type {
  SqlClearHistoryResponse,
  SqlCancelResponse,
  SqlExecuteRequest,
  SqlExecutionResponse,
  SqlHistoryEntry,
  SqlResultColumn,
  SqlResultSet,
} from "@rowscope/shared-types";
import { SQL_EXECUTION_STATUSES, SQL_HISTORY_STATUSES } from "@rowscope/shared-types";
import { z } from "zod";

import { dataCellValueSchema } from "./data.js";

export const MAX_SQL_LENGTH = 200_000;
export const MAX_SQL_HISTORY_LENGTH = 500;

const databaseNameSchema = z
  .string()
  .min(1, "Database name is required.")
  .max(512, "Database name is too long.")
  .refine((value) => !value.includes("\0"), "Database name must not contain NUL characters.");

export const sqlParameterSchema = z.union([z.string().max(4000), z.number(), z.boolean()]);

export const sqlExecuteRequestSchema = z.strictObject({
  executionId: z.uuid("Invalid execution ID."),
  sql: z
    .string()
    .min(1, "Enter a SQL statement.")
    .max(MAX_SQL_LENGTH, `SQL must be ${MAX_SQL_LENGTH} characters or fewer.`),
  parameters: z.array(sqlParameterSchema).max(1000).optional(),
}) satisfies z.ZodType<SqlExecuteRequest>;

export const sqlCancelParamsSchema = z.strictObject({
  executionId: z.uuid("Invalid execution ID."),
});

export const sqlResultColumnSchema = z.strictObject({
  name: z.string(),
  dataType: z.string().min(1).nullable(),
  dataTypeId: z.number().int().positive(),
}) satisfies z.ZodType<SqlResultColumn>;

export const sqlResultSetSchema = z.strictObject({
  command: z.string(),
  columns: z.array(sqlResultColumnSchema),
  rows: z.array(z.array(dataCellValueSchema)),
  returnedRows: z.number().int().nonnegative(),
  affectedRows: z.number().int().nonnegative().nullable(),
  truncated: z.boolean(),
}) satisfies z.ZodType<SqlResultSet>;

export const sqlExecutionResponseSchema = z.strictObject({
  executionId: z.uuid(),
  database: z.string().min(1),
  status: z.enum(SQL_EXECUTION_STATUSES),
  results: z.array(sqlResultSetSchema),
  returnedRows: z.number().int().nonnegative(),
  truncated: z.boolean(),
  durationMs: z.number().nonnegative(),
  transactionRolledBack: z.boolean(),
}) satisfies z.ZodType<SqlExecutionResponse>;

export const sqlCancelResponseSchema = z.strictObject({
  cancelled: z.boolean(),
}) satisfies z.ZodType<SqlCancelResponse>;

export const sqlHistoryEntrySchema = z.strictObject({
  id: z.uuid(),
  connectionId: z.uuid(),
  connectionName: z.string().min(1),
  database: z.string().min(1),
  sql: z.string().min(1),
  status: z.enum(SQL_HISTORY_STATUSES),
  durationMs: z.number().int().nonnegative(),
  rowCount: z.number().int().nonnegative(),
  errorMessage: z.string().min(1).nullable(),
  createdAt: z.iso.datetime(),
}) satisfies z.ZodType<SqlHistoryEntry>;

export const sqlHistoryListSchema = z.array(sqlHistoryEntrySchema);

export const sqlHistoryQuerySchema = z.strictObject({
  database: databaseNameSchema.optional(),
  search: z.string().trim().max(MAX_SQL_HISTORY_LENGTH).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type SqlHistoryQuery = z.infer<typeof sqlHistoryQuerySchema>;

export const sqlClearHistoryQuerySchema = z.strictObject({
  database: databaseNameSchema.optional(),
});

export type SqlClearHistoryQuery = z.infer<typeof sqlClearHistoryQuerySchema>;

export const sqlClearHistoryResponseSchema = z.strictObject({
  deleted: z.number().int().nonnegative(),
}) satisfies z.ZodType<SqlClearHistoryResponse>;

export { databaseNameSchema as sqlDatabaseParamSchema };
