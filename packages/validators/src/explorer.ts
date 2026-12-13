import type {
  ConstraintInfo,
  DatabaseInfo,
  ForeignKeyInfo,
  IndexInfo,
  IndexKeyColumn,
  PrimaryKeyInfo,
  RelationColumn,
  RelationStructure,
  RelationSummary,
  SchemaInfo,
} from "@rowscope/shared-types";
import {
  CONSTRAINT_TYPES,
  FOREIGN_KEY_MATCH_TYPES,
  REFERENTIAL_ACTIONS,
  RELATION_KINDS,
  TYPE_KINDS,
} from "@rowscope/shared-types";
import { z } from "zod";

const MAX_IDENTIFIER_LENGTH = 512;

/**
 * PostgreSQL identifiers can contain spaces and punctuation, so they are never
 * trimmed. NUL is the only character PostgreSQL forbids outright. Route
 * segments are URL-encoded by the shared path helpers.
 */
function identifierSchema(label: string) {
  return z
    .string()
    .min(1, `${label} is required.`)
    .max(MAX_IDENTIFIER_LENGTH, `${label} is too long.`)
    .refine((value) => !value.includes("\0"), `${label} must not contain NUL characters.`);
}

export const databaseNameSchema = identifierSchema("Database name");
export const schemaNameSchema = identifierSchema("Schema name");
export const relationNameSchema = identifierSchema("Relation name");

const booleanQueryParam = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

export const databaseListQuerySchema = z.strictObject({
  includeTemplates: booleanQueryParam,
});

export const schemaListQuerySchema = z.strictObject({
  includeSystem: booleanQueryParam,
});

export type DatabaseListQuery = z.infer<typeof databaseListQuerySchema>;
export type SchemaListQuery = z.infer<typeof schemaListQuerySchema>;

export const relationKindSchema = z.enum(RELATION_KINDS);

export const constraintTypeSchema = z.enum(CONSTRAINT_TYPES);

export const referentialActionSchema = z.enum(REFERENTIAL_ACTIONS);

export const foreignKeyMatchTypeSchema = z.enum(FOREIGN_KEY_MATCH_TYPES);

export const typeKindSchema = z.enum(TYPE_KINDS);

const nonNegativeInteger = z.number().int().nonnegative();

export const databaseInfoSchema = z.strictObject({
  name: z.string().min(1),
  owner: z.string().min(1),
  encoding: z.string().min(1),
  collation: z.string(),
  sizeBytes: nonNegativeInteger.nullable(),
  allowConnections: z.boolean(),
  isTemplate: z.boolean(),
  isSystem: z.boolean(),
  canConnect: z.boolean(),
}) satisfies z.ZodType<DatabaseInfo>;

export const databaseListSchema = z.array(databaseInfoSchema);

export const schemaInfoSchema = z.strictObject({
  name: z.string().min(1),
  owner: z.string().min(1),
  isSystem: z.boolean(),
  isUserSchema: z.boolean(),
}) satisfies z.ZodType<SchemaInfo>;

export const schemaListSchema = z.array(schemaInfoSchema);

export const relationSummarySchema = z.strictObject({
  schema: z.string().min(1),
  name: z.string().min(1),
  kind: relationKindSchema,
  owner: z.string().min(1),
  estimatedRows: nonNegativeInteger.nullable(),
  totalSizeBytes: nonNegativeInteger.nullable(),
}) satisfies z.ZodType<RelationSummary>;

export const relationListSchema = z.array(relationSummarySchema);

export const relationColumnSchema = z.strictObject({
  name: z.string().min(1),
  ordinalPosition: z.number().int().positive(),
  dataType: z.string().min(1),
  underlyingType: z.string().min(1),
  typeName: z.string().min(1),
  typeSchema: z.string().min(1),
  typeKind: typeKindSchema,
  isArray: z.boolean(),
  nullable: z.boolean(),
  defaultValue: z.string().nullable(),
  isIdentity: z.boolean(),
  identityGeneration: z.enum(["always", "by default"]).nullable(),
  isGenerated: z.boolean(),
  generatedKind: z.enum(["stored", "virtual"]).nullable(),
  isPrimaryKey: z.boolean(),
}) satisfies z.ZodType<RelationColumn>;

export const primaryKeyInfoSchema = z.strictObject({
  name: z.string().min(1),
  columns: z.array(z.string().min(1)),
}) satisfies z.ZodType<PrimaryKeyInfo>;

export const foreignKeyInfoSchema = z.strictObject({
  name: z.string().min(1),
  sourceSchema: z.string().min(1),
  sourceRelation: z.string().min(1),
  sourceColumns: z.array(z.string().min(1)),
  referencedSchema: z.string().min(1),
  referencedRelation: z.string().min(1),
  referencedColumns: z.array(z.string().min(1)),
  onUpdate: referentialActionSchema,
  onDelete: referentialActionSchema,
  matchType: foreignKeyMatchTypeSchema,
  deferrable: z.boolean(),
  initiallyDeferred: z.boolean(),
  definition: z.string().min(1),
}) satisfies z.ZodType<ForeignKeyInfo>;

export const indexKeyColumnSchema = z
  .strictObject({
    name: z.string().min(1).nullable(),
    expression: z.string().min(1).nullable(),
    ordinalPosition: z.number().int().positive(),
  })
  .superRefine((column, context) => {
    if ((column.name === null) === (column.expression === null)) {
      context.addIssue({
        code: "custom",
        message: "An index key must be either a column or an expression.",
      });
    }
  }) satisfies z.ZodType<IndexKeyColumn>;

export const indexInfoSchema = z.strictObject({
  name: z.string().min(1),
  method: z.string().min(1),
  unique: z.boolean(),
  primary: z.boolean(),
  columns: z.array(indexKeyColumnSchema),
  includedColumns: z.array(z.string().min(1)),
  predicate: z.string().nullable(),
  definition: z.string().min(1),
}) satisfies z.ZodType<IndexInfo>;

export const constraintInfoSchema = z.strictObject({
  name: z.string().min(1),
  type: constraintTypeSchema,
  columns: z.array(z.string().min(1)),
  definition: z.string().min(1),
  deferrable: z.boolean(),
  initiallyDeferred: z.boolean(),
  validated: z.boolean(),
  referencedSchema: z.string().min(1).nullable(),
  referencedRelation: z.string().min(1).nullable(),
  referencedColumns: z.array(z.string().min(1)),
}) satisfies z.ZodType<ConstraintInfo>;

export const relationStructureSchema = z.strictObject({
  schema: z.string().min(1),
  name: z.string().min(1),
  kind: relationKindSchema,
  owner: z.string().min(1),
  estimatedRows: nonNegativeInteger.nullable(),
  totalSizeBytes: nonNegativeInteger.nullable(),
  comment: z.string().nullable(),
  viewDefinition: z.string().nullable(),
  columns: z.array(relationColumnSchema),
  primaryKey: primaryKeyInfoSchema.nullable(),
  foreignKeys: z.array(foreignKeyInfoSchema),
  indexes: z.array(indexInfoSchema),
  constraints: z.array(constraintInfoSchema),
}) satisfies z.ZodType<RelationStructure>;

export type RelationKindValue = z.infer<typeof relationKindSchema>;
export type ConstraintTypeValue = z.infer<typeof constraintTypeSchema>;
export type ReferentialActionValue = z.infer<typeof referentialActionSchema>;
export type ForeignKeyMatchTypeValue = z.infer<typeof foreignKeyMatchTypeSchema>;
export type TypeKindValue = z.infer<typeof typeKindSchema>;
