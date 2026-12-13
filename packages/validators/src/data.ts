import type { DataCellValue, DataFilter, DataRowsResponse, DataSort } from "@rowscope/shared-types";
import {
  DATA_COUNT_MODES,
  DATA_FILTER_MODES,
  DATA_FILTER_OPERATORS,
  DATA_ORDERING_MODES,
  DATA_SORT_DIRECTIONS,
} from "@rowscope/shared-types";
import { z } from "zod";

import { relationColumnSchema } from "./explorer.js";

const MAX_IDENTIFIER_LENGTH = 512;
const MAX_JSON_QUERY_LENGTH = 20_000;
export const MAX_PAGE_SIZE = 200;
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_FILTERS = 20;
export const MAX_SORT_COLUMNS = 3;
export const MAX_SEARCH_LENGTH = 500;
export const MAX_SEARCH_COLUMNS = 50;

function identifierSchema(label: string) {
  return z
    .string()
    .min(1, `${label} is required.`)
    .max(MAX_IDENTIFIER_LENGTH, `${label} is too long.`)
    .refine((value) => !value.includes("\0"), `${label} must not contain NUL characters.`);
}

/**
 * Structured query parameters travel as URL-encoded JSON. Parsing is explicit
 * so a malformed value becomes a validation error, never SQL.
 */
function jsonParameter<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => {
    if (typeof value !== "string") {
      return value;
    }

    if (value.length > MAX_JSON_QUERY_LENGTH) {
      return value;
    }

    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }, schema);
}

export const dataSortSchema = z.strictObject({
  column: identifierSchema("Sort column"),
  direction: z.enum(DATA_SORT_DIRECTIONS),
}) satisfies z.ZodType<DataSort>;

export const dataFilterSchema = z.strictObject({
  column: identifierSchema("Filter column"),
  operator: z.enum(DATA_FILTER_OPERATORS),
  value: z
    .union([z.string().max(4000), z.number(), z.boolean(), z.array(z.string().max(1000)).max(100)])
    .optional(),
}) satisfies z.ZodType<DataFilter>;

export const dataRowsQuerySchema = z.strictObject({
  offset: z.coerce.number().int().min(0).max(10_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  columns: jsonParameter(z.array(identifierSchema("Column")).min(1).max(MAX_PAGE_SIZE)).optional(),
  sort: jsonParameter(z.array(dataSortSchema).max(MAX_SORT_COLUMNS)).optional(),
  filters: jsonParameter(z.array(dataFilterSchema).max(MAX_FILTERS)).optional(),
  filterMatch: z.enum(DATA_FILTER_MODES).default("all"),
  search: z.string().min(1).max(MAX_SEARCH_LENGTH).optional(),
  searchColumns: jsonParameter(
    z.array(identifierSchema("Search column")).min(1).max(MAX_SEARCH_COLUMNS),
  ).optional(),
  count: z.enum(DATA_COUNT_MODES).default("estimate"),
});

export type DataRowsQuery = z.infer<typeof dataRowsQuerySchema>;

const dataCellValueSchema: z.ZodType<DataCellValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number(),
    z.string(),
    z.array(dataCellValueSchema),
    z.record(z.string(), dataCellValueSchema),
  ]),
);

export const dataRowSchema = z.strictObject({
  values: z.record(z.string(), dataCellValueSchema),
});

export const dataTotalSchema = z.strictObject({
  mode: z.enum(["estimated", "exact"]),
  value: z.number().int().nonnegative(),
});

export const dataOrderingSchema = z.strictObject({
  mode: z.enum(DATA_ORDERING_MODES),
  stable: z.boolean(),
  tieBreakerColumns: z.array(z.string().min(1)),
});

export const dataRowsResponseSchema = z.strictObject({
  schema: z.string().min(1),
  relation: z.string().min(1),
  kind: z.enum(["table", "partitioned_table", "view", "materialized_view", "foreign_table"]),
  columns: z.array(relationColumnSchema),
  rows: z.array(dataRowSchema),
  offset: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  hasMore: z.boolean(),
  total: dataTotalSchema.nullable(),
  ordering: dataOrderingSchema,
  sort: z.array(dataSortSchema),
  searchColumns: z.array(z.string().min(1)),
}) satisfies z.ZodType<DataRowsResponse>;
