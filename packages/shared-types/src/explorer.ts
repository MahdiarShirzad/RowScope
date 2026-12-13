/**
 * Database Explorer contracts. Every value originates from PostgreSQL catalogs;
 * nothing in these types is derived from user-supplied or fabricated data.
 */

export const RELATION_KINDS = [
  "table",
  "partitioned_table",
  "view",
  "materialized_view",
  "foreign_table",
] as const;

export type RelationKind = (typeof RELATION_KINDS)[number];

export const CONSTRAINT_TYPES = [
  "primary_key",
  "foreign_key",
  "unique",
  "check",
  "exclusion",
] as const;

export type ConstraintType = (typeof CONSTRAINT_TYPES)[number];

export const REFERENTIAL_ACTIONS = [
  "no_action",
  "restrict",
  "cascade",
  "set_null",
  "set_default",
] as const;

export type ReferentialAction = (typeof REFERENTIAL_ACTIONS)[number];

export const FOREIGN_KEY_MATCH_TYPES = ["full", "partial", "simple"] as const;

export type ForeignKeyMatchType = (typeof FOREIGN_KEY_MATCH_TYPES)[number];

export const TYPE_KINDS = [
  "base",
  "composite",
  "domain",
  "enum",
  "range",
  "multirange",
  "pseudo",
  "array",
] as const;

export type TypeKind = (typeof TYPE_KINDS)[number];

export interface DatabaseInfo {
  name: string;
  owner: string;
  encoding: string;
  collation: string;
  /** Total on-disk size in bytes, or null when PostgreSQL could not report it. */
  sizeBytes: number | null;
  allowConnections: boolean;
  isTemplate: boolean;
  /** Built-in PostgreSQL databases such as `postgres`, `template0`, and `template1`. */
  isSystem: boolean;
  canConnect: boolean;
}

export interface SchemaInfo {
  name: string;
  owner: string;
  /** PostgreSQL internal schema such as `pg_catalog` or `information_schema`. */
  isSystem: boolean;
  isUserSchema: boolean;
}

export interface RelationSummary {
  schema: string;
  name: string;
  kind: RelationKind;
  owner: string;
  /**
   * Planner statistics estimate from `pg_class.reltuples`. This is never an
   * exact `COUNT(*)`; null means the relation has no usable estimate.
   */
  estimatedRows: number | null;
  /** Total relation size in bytes, or null when PostgreSQL could not report it. */
  totalSizeBytes: number | null;
}

export interface RelationColumn {
  name: string;
  ordinalPosition: number;
  /** Display type including modifiers, for example `numeric(12,2)` or `integer[]`. */
  dataType: string;
  /** Type without modifiers, for example `numeric` or `integer[]`. */
  underlyingType: string;
  /** Internal PostgreSQL type name, for example `int8` or `_text`. */
  typeName: string;
  /** Namespace that owns the type, for example `pg_catalog` or `app`. */
  typeSchema: string;
  typeKind: TypeKind;
  isArray: boolean;
  nullable: boolean;
  defaultValue: string | null;
  isIdentity: boolean;
  identityGeneration: "always" | "by default" | null;
  isGenerated: boolean;
  generatedKind: "stored" | "virtual" | null;
  isPrimaryKey: boolean;
}

export interface PrimaryKeyInfo {
  name: string;
  /** Primary key column names in key order. */
  columns: string[];
}

export interface ForeignKeyInfo {
  name: string;
  sourceSchema: string;
  sourceRelation: string;
  /** Source column names in constraint order. */
  sourceColumns: string[];
  referencedSchema: string;
  referencedRelation: string;
  /** Referenced column names paired by position with `sourceColumns`. */
  referencedColumns: string[];
  onUpdate: ReferentialAction;
  onDelete: ReferentialAction;
  matchType: ForeignKeyMatchType;
  deferrable: boolean;
  initiallyDeferred: boolean;
  definition: string;
}

export interface IndexKeyColumn {
  /** Column name for a plain column key, otherwise null for an expression key. */
  name: string | null;
  /** Expression text for an expression key, otherwise null. */
  expression: string | null;
  ordinalPosition: number;
}

export interface IndexInfo {
  name: string;
  method: string;
  unique: boolean;
  primary: boolean;
  /** Key columns and expressions in index order. */
  columns: IndexKeyColumn[];
  /** Non-key columns attached with `INCLUDE`. */
  includedColumns: string[];
  /** Partial-index predicate, or null for a complete index. */
  predicate: string | null;
  definition: string;
}

export interface ConstraintInfo {
  name: string;
  type: ConstraintType;
  /** Columns referenced by the constraint, in constraint order. */
  columns: string[];
  definition: string;
  deferrable: boolean;
  initiallyDeferred: boolean;
  validated: boolean;
  referencedSchema: string | null;
  referencedRelation: string | null;
  referencedColumns: string[];
}

export interface RelationStructure extends RelationSummary {
  comment: string | null;
  /** View or materialized view definition; null for tables and foreign tables. */
  viewDefinition: string | null;
  columns: RelationColumn[];
  primaryKey: PrimaryKeyInfo | null;
  foreignKeys: ForeignKeyInfo[];
  indexes: IndexInfo[];
  constraints: ConstraintInfo[];
}
