import type {
  ConstraintInfo,
  ConstraintType,
  DatabaseInfo,
  ForeignKeyInfo,
  ForeignKeyMatchType,
  IndexInfo,
  IndexKeyColumn,
  PrimaryKeyInfo,
  ReferentialAction,
  RelationColumn,
  RelationKind,
  RelationSummary,
  SchemaInfo,
  TypeKind,
} from "@rowscope/shared-types";
import type { Pool, QueryResultRow } from "pg";

/**
 * Read-only catalog access for the Database Explorer. Every query either uses a
 * bound parameter or an OID resolved from a parameter; user-controlled names
 * are never interpolated into SQL.
 */

interface DatabaseRow extends QueryResultRow {
  name: string;
  owner: string;
  encoding: string;
  collation: string;
  size_bytes: string | null;
  allow_connections: boolean;
  is_template: boolean;
  is_system: boolean;
  can_connect: boolean;
}

interface SchemaRow extends QueryResultRow {
  name: string;
  owner: string;
  is_system: boolean;
}

interface RelationRow extends QueryResultRow {
  name: string;
  kind: RelationKind;
  owner: string;
  estimated_rows: string | null;
  total_size_bytes: string | null;
}

interface ResolvedRelationRow extends RelationRow {
  oid: string;
  schema: string;
  comment: string | null;
  view_definition: string | null;
}

interface ColumnRow extends QueryResultRow {
  name: string;
  ordinal_position: number;
  data_type: string;
  underlying_type: string;
  type_name: string;
  type_schema: string;
  type_kind: TypeKind;
  is_array: boolean;
  nullable: boolean;
  default_value: string | null;
  is_identity: boolean;
  identity_generation: "always" | "by default" | null;
  is_generated: boolean;
  generated_kind: "stored" | "virtual" | null;
  is_primary_key: boolean;
}

interface PrimaryKeyRow extends QueryResultRow {
  name: string;
  columns: string[];
}

interface ForeignKeyRow extends QueryResultRow {
  name: string;
  source_schema: string;
  source_relation: string;
  source_columns: string[];
  referenced_schema: string;
  referenced_relation: string;
  referenced_columns: string[];
  on_update: ReferentialAction;
  on_delete: ReferentialAction;
  match_type: ForeignKeyMatchType;
  deferrable: boolean;
  initially_deferred: boolean;
  definition: string;
}

interface IndexRow extends QueryResultRow {
  name: string;
  method: string;
  is_unique: boolean;
  is_primary: boolean;
  columns: unknown;
  included_columns: string[];
  predicate: string | null;
  definition: string;
}

interface ConstraintRow extends QueryResultRow {
  name: string;
  type: ConstraintType;
  columns: string[];
  definition: string;
  deferrable: boolean;
  initially_deferred: boolean;
  validated: boolean;
  referenced_schema: string | null;
  referenced_relation: string | null;
  referenced_columns: string[];
}

interface OidRow extends QueryResultRow {
  oid: string;
}

export interface ResolvedRelation extends RelationSummary {
  oid: string;
  comment: string | null;
  viewDefinition: string | null;
}

const DATABASE_COLUMNS = `
  d.datname AS name,
  pg_get_userbyid(d.datdba) AS owner,
  pg_encoding_to_char(d.encoding) AS encoding,
  d.datcollate AS collation,
  CASE
    WHEN has_database_privilege(d.oid, 'CONNECT') THEN pg_database_size(d.oid)
  END AS size_bytes,
  d.datallowconn AS allow_connections,
  d.datistemplate AS is_template,
  d.datname IN ('postgres', 'template0', 'template1') AS is_system,
  (d.datallowconn AND has_database_privilege(d.oid, 'CONNECT')) AS can_connect
`;

const RELATION_KIND_SQL = `
  CASE c.relkind
    WHEN 'r' THEN 'table'
    WHEN 'p' THEN 'partitioned_table'
    WHEN 'v' THEN 'view'
    WHEN 'm' THEN 'materialized_view'
    WHEN 'f' THEN 'foreign_table'
  END
`;

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  const number = typeof value === "number" ? value : Number(value);

  if (!Number.isFinite(number) || number < 0) {
    return null;
  }

  return Math.trunc(number);
}

function mapDatabase(row: DatabaseRow): DatabaseInfo {
  return {
    name: row.name,
    owner: row.owner,
    encoding: row.encoding,
    collation: row.collation,
    sizeBytes: toNumberOrNull(row.size_bytes),
    allowConnections: row.allow_connections,
    isTemplate: row.is_template,
    isSystem: row.is_system,
    canConnect: row.can_connect,
  };
}

export function mapRelation(row: RelationRow, schema: string): RelationSummary {
  return {
    schema,
    name: row.name,
    kind: row.kind,
    owner: row.owner,
    estimatedRows: toNumberOrNull(row.estimated_rows),
    totalSizeBytes: toNumberOrNull(row.total_size_bytes),
  };
}

async function query<Row extends QueryResultRow>(
  pool: Pool,
  sql: string,
  parameters: unknown[] = [],
): Promise<Row[]> {
  const result = await pool.query<Row>(sql, parameters);

  return result.rows;
}

export async function listDatabases(
  pool: Pool,
  includeTemplates: boolean,
): Promise<DatabaseInfo[]> {
  const rows = await query<DatabaseRow>(
    pool,
    `
      SELECT ${DATABASE_COLUMNS}
      FROM pg_database d
      WHERE has_database_privilege(d.oid, 'CONNECT')
        AND d.datallowconn
        AND ($1::boolean OR NOT d.datistemplate)
      ORDER BY (d.datname IN ('postgres', 'template0', 'template1')), d.datname
    `,
    [includeTemplates],
  );

  return rows.map(mapDatabase);
}

/** Look up a single database without applying the explorer's list filters. */
export async function findDatabase(pool: Pool, database: string): Promise<DatabaseInfo | null> {
  const rows = await query<DatabaseRow>(
    pool,
    `
      SELECT ${DATABASE_COLUMNS}
      FROM pg_database d
      WHERE d.datname = $1
    `,
    [database],
  );

  const row = rows[0];

  return row ? mapDatabase(row) : null;
}

export async function listSchemas(pool: Pool, includeSystem: boolean): Promise<SchemaInfo[]> {
  const rows = await query<SchemaRow>(
    pool,
    `
      SELECT
        n.nspname AS name,
        pg_get_userbyid(n.nspowner) AS owner,
        (n.nspname = 'information_schema' OR n.nspname ~ '^pg_') AS is_system
      FROM pg_namespace n
      WHERE has_schema_privilege(n.oid, 'USAGE')
        AND ($1::boolean OR NOT (n.nspname = 'information_schema' OR n.nspname ~ '^pg_'))
      ORDER BY is_system, n.nspname
    `,
    [includeSystem],
  );

  return rows.map((row) => ({
    name: row.name,
    owner: row.owner,
    isSystem: row.is_system,
    isUserSchema: !row.is_system,
  }));
}

export async function findSchemaOid(pool: Pool, schema: string): Promise<string | null> {
  const rows = await query<OidRow>(
    pool,
    `
      SELECT n.oid::text AS oid
      FROM pg_namespace n
      WHERE n.nspname = $1
        AND has_schema_privilege(n.oid, 'USAGE')
    `,
    [schema],
  );

  return rows[0]?.oid ?? null;
}

export async function listRelations(
  pool: Pool,
  schema: string,
  schemaOid: string,
): Promise<RelationSummary[]> {
  const rows = await query<RelationRow>(
    pool,
    `
      SELECT
        c.relname AS name,
        ${RELATION_KIND_SQL} AS kind,
        pg_get_userbyid(c.relowner) AS owner,
        CASE WHEN c.reltuples >= 0 THEN c.reltuples::bigint END AS estimated_rows,
        pg_total_relation_size(c.oid) AS total_size_bytes
      FROM pg_class c
      WHERE c.relnamespace = $1::oid
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND has_table_privilege(
          c.oid,
          'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'
        )
      ORDER BY
        CASE c.relkind
          WHEN 'r' THEN 0
          WHEN 'p' THEN 1
          WHEN 'v' THEN 2
          WHEN 'm' THEN 3
          WHEN 'f' THEN 4
        END,
        c.relname
    `,
    [schemaOid],
  );

  return rows.map((row) => mapRelation(row, schema));
}

export async function resolveRelation(
  pool: Pool,
  schema: string,
  relation: string,
): Promise<ResolvedRelation | null> {
  const rows = await query<ResolvedRelationRow>(
    pool,
    `
      SELECT
        c.oid::text AS oid,
        n.nspname AS schema,
        c.relname AS name,
        ${RELATION_KIND_SQL} AS kind,
        pg_get_userbyid(c.relowner) AS owner,
        CASE WHEN c.reltuples >= 0 THEN c.reltuples::bigint END AS estimated_rows,
        pg_total_relation_size(c.oid) AS total_size_bytes,
        obj_description(c.oid, 'pg_class') AS comment,
        CASE
          WHEN c.relkind IN ('v', 'm') THEN pg_get_viewdef(c.oid, true)
        END AS view_definition
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1
        AND c.relname = $2
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND has_table_privilege(
          c.oid,
          'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'
        )
    `,
    [schema, relation],
  );

  const row = rows[0];

  if (!row) {
    return null;
  }

  return {
    ...mapRelation(row, row.schema),
    oid: row.oid,
    comment: row.comment,
    viewDefinition: row.view_definition,
  };
}

/**
 * Resolve a relation for record browsing. Row access requires SELECT, so this
 * check is stricter than the explorer's metadata privilege check.
 */
export async function resolveRelationForRows(
  pool: Pool,
  schema: string,
  relation: string,
): Promise<ResolvedRelation | null> {
  const rows = await query<ResolvedRelationRow>(
    pool,
    `
      SELECT
        c.oid::text AS oid,
        n.nspname AS schema,
        c.relname AS name,
        ${RELATION_KIND_SQL} AS kind,
        pg_get_userbyid(c.relowner) AS owner,
        CASE WHEN c.reltuples >= 0 THEN c.reltuples::bigint END AS estimated_rows,
        pg_total_relation_size(c.oid) AS total_size_bytes,
        obj_description(c.oid, 'pg_class') AS comment,
        NULL::text AS view_definition
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1
        AND c.relname = $2
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND has_table_privilege(c.oid, 'SELECT')
    `,
    [schema, relation],
  );

  const row = rows[0];

  if (!row) {
    return null;
  }

  return {
    ...mapRelation(row, row.schema),
    oid: row.oid,
    comment: row.comment,
    viewDefinition: null,
  };
}

export async function readColumns(pool: Pool, relationOid: string): Promise<RelationColumn[]> {
  const rows = await query<ColumnRow>(
    pool,
    `
      SELECT
        a.attname AS name,
        a.attnum AS ordinal_position,
        format_type(a.atttypid, a.atttypmod) AS data_type,
        format_type(a.atttypid, NULL) AS underlying_type,
        t.typname AS type_name,
        tn.nspname AS type_schema,
        CASE
          WHEN t.typcategory = 'A' THEN 'array'
          WHEN t.typtype = 'b' THEN 'base'
          WHEN t.typtype = 'c' THEN 'composite'
          WHEN t.typtype = 'd' THEN 'domain'
          WHEN t.typtype = 'e' THEN 'enum'
          WHEN t.typtype = 'r' THEN 'range'
          WHEN t.typtype = 'm' THEN 'multirange'
          WHEN t.typtype = 'p' THEN 'pseudo'
          ELSE 'base'
        END AS type_kind,
        (t.typcategory = 'A') AS is_array,
        NOT a.attnotnull AS nullable,
        pg_get_expr(ad.adbin, ad.adrelid) AS default_value,
        (a.attidentity <> '') AS is_identity,
        CASE a.attidentity
          WHEN 'a' THEN 'always'
          WHEN 'd' THEN 'by default'
        END AS identity_generation,
        (a.attgenerated <> '') AS is_generated,
        CASE a.attgenerated
          WHEN 's' THEN 'stored'
          WHEN 'v' THEN 'virtual'
        END AS generated_kind,
        EXISTS (
          SELECT 1
          FROM pg_index i
          WHERE i.indrelid = a.attrelid
            AND i.indisprimary
            AND a.attnum = ANY (i.indkey)
        ) AS is_primary_key
      FROM pg_attribute a
      JOIN pg_type t ON t.oid = a.atttypid
      JOIN pg_namespace tn ON tn.oid = t.typnamespace
      LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
      WHERE a.attrelid = $1::oid
        AND a.attnum > 0
        AND NOT a.attisdropped
      ORDER BY a.attnum
    `,
    [relationOid],
  );

  return rows.map((row) => ({
    name: row.name,
    ordinalPosition: row.ordinal_position,
    dataType: row.data_type,
    underlyingType: row.underlying_type,
    typeName: row.type_name,
    typeSchema: row.type_schema,
    typeKind: row.type_kind,
    isArray: row.is_array,
    nullable: row.nullable,
    defaultValue: row.default_value,
    isIdentity: row.is_identity,
    identityGeneration: row.identity_generation,
    isGenerated: row.is_generated,
    generatedKind: row.generated_kind,
    isPrimaryKey: row.is_primary_key,
  }));
}

export async function readPrimaryKey(
  pool: Pool,
  relationOid: string,
): Promise<PrimaryKeyInfo | null> {
  const rows = await query<PrimaryKeyRow>(
    pool,
    `
      SELECT
        con.conname AS name,
        ARRAY(
          SELECT a.attname
          FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
          ORDER BY k.ord
        )::text[] AS columns
      FROM pg_constraint con
      WHERE con.conrelid = $1::oid
        AND con.contype = 'p'
    `,
    [relationOid],
  );

  const row = rows[0];

  return row ? { name: row.name, columns: row.columns } : null;
}

export async function readForeignKeys(pool: Pool, relationOid: string): Promise<ForeignKeyInfo[]> {
  const rows = await query<ForeignKeyRow>(
    pool,
    `
      SELECT
        con.conname AS name,
        src_ns.nspname AS source_schema,
        src.relname AS source_relation,
        dst_ns.nspname AS referenced_schema,
        dst.relname AS referenced_relation,
        ARRAY(
          SELECT a.attname
          FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
          ORDER BY k.ord
        )::text[] AS source_columns,
        ARRAY(
          SELECT a.attname
          FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum
          ORDER BY k.ord
        )::text[] AS referenced_columns,
        CASE con.confupdtype
          WHEN 'a' THEN 'no_action'
          WHEN 'r' THEN 'restrict'
          WHEN 'c' THEN 'cascade'
          WHEN 'n' THEN 'set_null'
          WHEN 'd' THEN 'set_default'
        END AS on_update,
        CASE con.confdeltype
          WHEN 'a' THEN 'no_action'
          WHEN 'r' THEN 'restrict'
          WHEN 'c' THEN 'cascade'
          WHEN 'n' THEN 'set_null'
          WHEN 'd' THEN 'set_default'
        END AS on_delete,
        CASE con.confmatchtype
          WHEN 'f' THEN 'full'
          WHEN 'p' THEN 'partial'
          ELSE 'simple'
        END AS match_type,
        con.condeferrable AS deferrable,
        con.condeferred AS initially_deferred,
        pg_get_constraintdef(con.oid, true) AS definition
      FROM pg_constraint con
      JOIN pg_class src ON src.oid = con.conrelid
      JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
      JOIN pg_class dst ON dst.oid = con.confrelid
      JOIN pg_namespace dst_ns ON dst_ns.oid = dst.relnamespace
      WHERE con.conrelid = $1::oid
        AND con.contype = 'f'
      ORDER BY con.conname
    `,
    [relationOid],
  );

  return rows.map((row) => ({
    name: row.name,
    sourceSchema: row.source_schema,
    sourceRelation: row.source_relation,
    sourceColumns: row.source_columns,
    referencedSchema: row.referenced_schema,
    referencedRelation: row.referenced_relation,
    referencedColumns: row.referenced_columns,
    onUpdate: row.on_update,
    onDelete: row.on_delete,
    matchType: row.match_type,
    deferrable: row.deferrable,
    initiallyDeferred: row.initially_deferred,
    definition: row.definition,
  }));
}

function mapIndexColumns(value: unknown): IndexKeyColumn[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const columns: IndexKeyColumn[] = [];

  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) {
      continue;
    }

    const record = entry as Record<string, unknown>;
    const ordinalPosition = toNumberOrNull(record.ordinalPosition);
    const name = typeof record.name === "string" ? record.name : null;
    const expression = typeof record.expression === "string" ? record.expression : null;

    if (ordinalPosition === null) {
      continue;
    }

    columns.push({ name, expression, ordinalPosition });
  }

  return columns;
}

export async function readIndexes(pool: Pool, relationOid: string): Promise<IndexInfo[]> {
  const rows = await query<IndexRow>(
    pool,
    `
      SELECT
        i.relname AS name,
        am.amname AS method,
        ix.indisunique AS is_unique,
        ix.indisprimary AS is_primary,
        pg_get_expr(ix.indpred, ix.indrelid, true) AS predicate,
        pg_get_indexdef(ix.indexrelid) AS definition,
        COALESCE(
          (
            SELECT jsonb_agg(
              jsonb_build_object(
                'name', CASE WHEN k.attnum = 0 THEN NULL ELSE a.attname END,
                'expression',
                  CASE
                    WHEN k.attnum = 0
                      THEN pg_get_indexdef(ix.indexrelid, k.ord::int, true)
                  END,
                'ordinalPosition', k.ord
              )
              ORDER BY k.ord
            )
            FROM unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
            LEFT JOIN pg_attribute a
              ON a.attrelid = ix.indrelid AND a.attnum = k.attnum
            WHERE k.ord <= ix.indnkeyatts
          ),
          '[]'::jsonb
        ) AS columns,
        ARRAY(
          SELECT a.attname
          FROM unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = ix.indrelid AND a.attnum = k.attnum
          WHERE k.ord > ix.indnkeyatts
          ORDER BY k.ord
        )::text[] AS included_columns
      FROM pg_index ix
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN pg_am am ON am.oid = i.relam
      WHERE ix.indrelid = $1::oid
      ORDER BY i.relname
    `,
    [relationOid],
  );

  return rows.map((row) => ({
    name: row.name,
    method: row.method,
    unique: row.is_unique,
    primary: row.is_primary,
    columns: mapIndexColumns(row.columns),
    includedColumns: row.included_columns,
    predicate: row.predicate,
    definition: row.definition,
  }));
}

export async function readConstraints(pool: Pool, relationOid: string): Promise<ConstraintInfo[]> {
  const rows = await query<ConstraintRow>(
    pool,
    `
      SELECT
        con.conname AS name,
        CASE con.contype
          WHEN 'p' THEN 'primary_key'
          WHEN 'f' THEN 'foreign_key'
          WHEN 'u' THEN 'unique'
          WHEN 'c' THEN 'check'
          WHEN 'x' THEN 'exclusion'
        END AS type,
        ARRAY(
          SELECT a.attname
          FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
          ORDER BY k.ord
        )::text[] AS columns,
        pg_get_constraintdef(con.oid, true) AS definition,
        con.condeferrable AS deferrable,
        con.condeferred AS initially_deferred,
        con.convalidated AS validated,
        ref_ns.nspname AS referenced_schema,
        ref.relname AS referenced_relation,
        ARRAY(
          SELECT a.attname
          FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum
          ORDER BY k.ord
        )::text[] AS referenced_columns
      FROM pg_constraint con
      LEFT JOIN pg_class ref ON ref.oid = con.confrelid
      LEFT JOIN pg_namespace ref_ns ON ref_ns.oid = ref.relnamespace
      WHERE con.conrelid = $1::oid
        AND con.contype IN ('p', 'f', 'u', 'c', 'x')
      ORDER BY
        CASE con.contype
          WHEN 'p' THEN 0
          WHEN 'f' THEN 1
          WHEN 'u' THEN 2
          WHEN 'c' THEN 3
          WHEN 'x' THEN 4
        END,
        con.conname
    `,
    [relationOid],
  );

  return rows.map((row) => ({
    name: row.name,
    type: row.type,
    columns: row.columns,
    definition: row.definition,
    deferrable: row.deferrable,
    initiallyDeferred: row.initially_deferred,
    validated: row.validated,
    referencedSchema: row.referenced_schema,
    referencedRelation: row.referenced_relation,
    referencedColumns: row.referenced_columns,
  }));
}
